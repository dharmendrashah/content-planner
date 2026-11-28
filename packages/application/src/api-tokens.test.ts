import { describe, expect, it } from "vitest";
import { InMemoryApiTokens } from "./testing/fakes";
import { ApiTokenLimitError, InvalidTokenNameError, ManageApiTokens, hashToken } from "./api-tokens";

const now = new Date("2026-11-29T10:00:00Z");
const make = (max = 3) => {
  const repo = new InMemoryApiTokens();
  return { repo, tokens: new ManageApiTokens({ tokens: repo, clock: { now: () => now }, maxPerUser: max }) };
};

describe("ManageApiTokens", () => {
  it("issues a token that is shown once, and stores only its hash", async () => {
    const { tokens, repo } = make();
    const { token, record } = await tokens.issue("u1", "Claude Desktop");
    expect(token).toMatch(/^dbk_[A-Za-z0-9_-]{43}$/);
    expect(record).toMatchObject({ name: "Claude Desktop", prefix: token.slice(0, 8), lastUsedAt: null });
    expect(JSON.stringify(repo.rows)).not.toContain(token);
    expect(repo.rows[0]?.hash).toBe(await hashToken(token));
  });

  it("turns a token back into the user who owns it, and notes when it was used", async () => {
    const { tokens } = make();
    const { token } = await tokens.issue("u1", "a");
    expect(await tokens.authenticate(token)).toBe("u1");
    expect((await tokens.list("u1"))[0]?.lastUsedAt).toEqual(now);
  });

  it("does not know an unknown, malformed or revoked token", async () => {
    const { tokens } = make();
    const { token, record } = await tokens.issue("u1", "a");
    expect(await tokens.authenticate("dbk_" + "x".repeat(43))).toBeNull();
    expect(await tokens.authenticate("not-a-token")).toBeNull();
    expect(await tokens.authenticate("")).toBeNull();
    expect(await tokens.revoke("u1", record.id)).toBe(true);
    expect(await tokens.authenticate(token)).toBeNull();
  });

  it("lists only the caller's tokens, and the caller cannot revoke someone else's", async () => {
    const { tokens } = make();
    const mine = await tokens.issue("u1", "mine");
    await tokens.issue("u2", "theirs");
    expect((await tokens.list("u1")).map((t) => t.name)).toEqual(["mine"]);
    expect(await tokens.revoke("u2", mine.record.id)).toBe(false);
    expect(await tokens.authenticate(mine.token)).toBe("u1");
  });

  it("caps the number of live tokens, and a revoked one frees a place", async () => {
    const { tokens } = make(2);
    const first = await tokens.issue("u1", "1");
    await tokens.issue("u1", "2");
    await expect(tokens.issue("u1", "3")).rejects.toBeInstanceOf(ApiTokenLimitError);
    await tokens.revoke("u1", first.record.id);
    await expect(tokens.issue("u1", "3")).resolves.toBeDefined();
  });

  it("needs a short, non-empty name", async () => {
    const { tokens } = make();
    await expect(tokens.issue("u1", "  ")).rejects.toBeInstanceOf(InvalidTokenNameError);
    await expect(tokens.issue("u1", "x".repeat(61))).rejects.toBeInstanceOf(InvalidTokenNameError);
    expect((await tokens.issue("u1", "  padded  ")).record.name).toBe("padded");
  });
});
