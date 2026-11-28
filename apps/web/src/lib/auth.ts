const encoder = new TextEncoder();
const SEVEN_DAYS_MS = 7 * 24 * 3_600_000;
const TEN_MINUTES_MS = 10 * 60_000;

export const SESSION_COOKIE = "daybook_session";
export const SESSION_TTL_SECONDS = SEVEN_DAYS_MS / 1000;
/** The ID token from sign-in, kept only so signing out can tell Authentik which session to end. */
export const ID_TOKEN_COOKIE = "daybook_idt";
export const FLOW_COOKIE = "daybook_signin";
export const FLOW_TTL_SECONDS = TEN_MINUTES_MS / 1000;

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

const hmac = async (secret: string, data: string): Promise<string> => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
};

const constantTimeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** A cookie value that says which user is signed in. Signed, so it cannot be changed or made up. */
export const createSessionToken = async (secret: string, userId: string, now: number): Promise<string> => {
  const expires = now + SEVEN_DAYS_MS;
  return `${userId}.${expires}.${await hmac(secret, `session:${userId}:${expires}`)}`;
};

/** The user id inside a valid, unexpired session cookie, or null. */
export const readSessionToken = async (token: string | undefined, secret: string, now: number): Promise<string | null> => {
  if (!token) return null;
  const [userId, expiresText, signature, ...rest] = token.split(".");
  if (!userId || !expiresText || !signature || rest.length > 0) return null;
  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires < now) return null;
  return constantTimeEqual(signature, await hmac(secret, `session:${userId}:${expires}`)) ? userId : null;
};

export interface SignInFlow {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

const toBase64Url = (text: string): string => btoa(String.fromCharCode(...encoder.encode(text))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const fromBase64Url = (text: string): string => {
  const padded = text.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
};

/** What has to survive the round trip to Authentik, kept in a short-lived signed cookie. */
export const sealSignInFlow = async (secret: string, flow: SignInFlow, now: number): Promise<string> => {
  const body = toBase64Url(JSON.stringify({ ...flow, exp: now + TEN_MINUTES_MS }));
  return `${body}.${await hmac(secret, `flow:${body}`)}`;
};

export const openSignInFlow = async (value: string | undefined, secret: string, now: number): Promise<SignInFlow | null> => {
  if (!value) return null;
  const [body, signature, ...rest] = value.split(".");
  if (!body || !signature || rest.length > 0) return null;
  if (!constantTimeEqual(signature, await hmac(secret, `flow:${body}`))) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(body)) as Partial<SignInFlow> & { exp?: number };
    if (typeof parsed.exp !== "number" || parsed.exp < now) return null;
    if (typeof parsed.state !== "string" || typeof parsed.nonce !== "string" || typeof parsed.verifier !== "string") return null;
    return { state: parsed.state, nonce: parsed.nonce, verifier: parsed.verifier };
  } catch {
    return null;
  }
};
