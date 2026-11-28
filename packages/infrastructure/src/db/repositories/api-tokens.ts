import { and, desc, eq, isNull } from "drizzle-orm";
import type { ApiToken, ApiTokenRepository } from "@planner/application";
import type { Database } from "../client";
import { apiTokens } from "../schema";

type Row = typeof apiTokens.$inferSelect;

const toToken = (row: Row): ApiToken => ({ id: row.id, name: row.name, prefix: row.prefix, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt });

/** Takes the user as an argument, not at construction, because a token is looked up before anyone is known. */
export class DrizzleApiTokenRepository implements ApiTokenRepository {
  constructor(private readonly db: Database) {}

  async create(input: { userId: string; name: string; hash: string; prefix: string }): Promise<ApiToken> {
    const [row] = await this.db.insert(apiTokens).values({ userId: input.userId, name: input.name, tokenHash: input.hash, prefix: input.prefix }).returning();
    if (!row) throw new Error("Insert returned no token");
    return toToken(row);
  }

  async findOwner(hash: string): Promise<{ tokenId: string; userId: string } | null> {
    const [row] = await this.db.select({ id: apiTokens.id, userId: apiTokens.userId }).from(apiTokens).where(and(eq(apiTokens.tokenHash, hash), isNull(apiTokens.revokedAt))).limit(1);
    return row ? { tokenId: row.id, userId: row.userId } : null;
  }

  async markUsed(tokenId: string, at: Date): Promise<void> {
    await this.db.update(apiTokens).set({ lastUsedAt: at }).where(eq(apiTokens.id, tokenId));
  }

  async listForUser(userId: string): Promise<ApiToken[]> {
    const rows = await this.db.select().from(apiTokens).where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt))).orderBy(desc(apiTokens.createdAt));
    return rows.map(toToken);
  }

  async revoke(userId: string, tokenId: string): Promise<boolean> {
    const rows = await this.db
      .update(apiTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
      .returning({ id: apiTokens.id });
    return rows.length > 0;
  }
}
