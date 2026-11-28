import type { Clock } from "./ports";

export interface ApiToken {
  readonly id: string;
  readonly name: string;
  /** The first characters of the token, so a person can tell their tokens apart. Not enough to use it. */
  readonly prefix: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

export interface ApiTokenRepository {
  create(input: { userId: string; name: string; hash: string; prefix: string }): Promise<ApiToken>;
  /** The owner of a token that has not been revoked. */
  findOwner(hash: string): Promise<{ tokenId: string; userId: string } | null>;
  markUsed(tokenId: string, at: Date): Promise<void>;
  /** Tokens that have not been revoked, newest first. */
  listForUser(userId: string): Promise<ApiToken[]>;
  /** Revokes one of this user's tokens. False when there is no such live token for them. */
  revoke(userId: string, tokenId: string): Promise<boolean>;
}

export class ApiTokenLimitError extends Error {
  constructor(max: number) {
    super(`You can have at most ${max} active tokens. Revoke one first.`);
    this.name = "ApiTokenLimitError";
  }
}

export class InvalidTokenNameError extends Error {
  constructor() {
    super("Give the token a name of 1 to 60 characters, such as the app it is for.");
    this.name = "InvalidTokenNameError";
  }
}

const PREFIX = "dbk_";
const PREFIX_SHOWN = 8;
const TOKEN_PATTERN = /^dbk_[A-Za-z0-9_-]{43}$/;

export const hashToken = async (token: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");

const generateToken = (): string =>
  PREFIX + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/**
 * Personal API tokens for connecting other tools, such as an AI assistant over MCP. A token is random and long, so a
 * plain SHA-256 of it is enough to store: the token itself is shown once and never kept.
 */
export class ManageApiTokens {
  constructor(private readonly deps: { tokens: ApiTokenRepository; clock: Clock; maxPerUser: number }) {}

  async issue(userId: string, rawName: string): Promise<{ token: string; record: ApiToken }> {
    const name = rawName.trim();
    if (name.length < 1 || name.length > 60) throw new InvalidTokenNameError();
    if ((await this.deps.tokens.listForUser(userId)).length >= this.deps.maxPerUser) throw new ApiTokenLimitError(this.deps.maxPerUser);
    const token = generateToken();
    const record = await this.deps.tokens.create({ userId, name, hash: await hashToken(token), prefix: token.slice(0, PREFIX_SHOWN) });
    return { token, record };
  }

  /** The id of the user a token belongs to, or null if it is not a live token. */
  async authenticate(token: string): Promise<string | null> {
    if (!TOKEN_PATTERN.test(token)) return null;
    const owner = await this.deps.tokens.findOwner(await hashToken(token));
    if (!owner) return null;
    await this.deps.tokens.markUsed(owner.tokenId, this.deps.clock.now());
    return owner.userId;
  }

  list(userId: string): Promise<ApiToken[]> {
    return this.deps.tokens.listForUser(userId);
  }

  revoke(userId: string, tokenId: string): Promise<boolean> {
    return this.deps.tokens.revoke(userId, tokenId);
  }
}
