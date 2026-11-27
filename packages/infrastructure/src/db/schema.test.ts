import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { posts } from "./schema";
import { startTestDatabase, type TestDatabase } from "./testing";

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
});

afterAll(async () => {
  await database.stop();
});

const vec = (...head: number[]): number[] => [...head, ...new Array<number>(384 - head.length).fill(0)];

const row = (externalId: string, embedding: number[]) => ({
  source: "collected",
  platform: "reddit",
  externalId,
  url: `https://example.com/${externalId}`,
  authorHandle: "a",
  text: externalId,
  mediaType: "text",
  postedAt: new Date(),
  embedding,
  embeddingModel: "test",
});

describe("schema", () => {
  it("finds the cosine-nearest post", async () => {
    await database.db.insert(posts).values([row("near", vec(1, 0.1)), row("far", vec(0, 1))]);
    const query = `[${vec(1, 0).join(",")}]`;
    const result = await database.db.execute<{ external_id: string }>(
      sql`SELECT external_id FROM posts ORDER BY embedding <=> ${query}::vector LIMIT 1`,
    );
    expect(result.rows[0]?.external_id).toBe("near");
  });

  it("rejects a duplicate (platform, external_id)", async () => {
    await database.db.insert(posts).values(row("dup", vec(1)));
    await expect(database.db.insert(posts).values(row("dup", vec(1)))).rejects.toThrow();
  });

  it("rejects an embedding of the wrong size", async () => {
    await expect(database.db.insert(posts).values(row("short", [1, 2, 3]))).rejects.toThrow();
  });
});
