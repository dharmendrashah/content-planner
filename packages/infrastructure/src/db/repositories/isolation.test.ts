import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { NicheProfile, Post } from "@planner/domain";
import { createTestUser, startTestDatabase, type TestDatabase } from "../testing";
import {
  DrizzleAnalysisRepository,
  DrizzleApiTokenRepository,
  DrizzleCollectorRunRepository,
  DrizzleLearningRepository,
  DrizzleNicheRepository,
  DrizzlePlaybookRepository,
  DrizzlePostRepository,
  DrizzleTaskRepository,
  DrizzleUserRepository,
} from "./index";

let database: TestDatabase;
const now = new Date("2026-11-27T12:00:00Z");
let alice: string;
let bob: string;

beforeAll(async () => {
  database = await startTestDatabase();
});
afterAll(async () => {
  await database.stop();
});
beforeEach(async () => {
  await database.db.execute(
    sql`TRUNCATE users, api_tokens, posts, niche_profiles, collector_runs, playbooks, tasks, post_metric_snapshots, post_analyses, task_outcomes CASCADE`,
  );
  alice = await createTestUser(database.db, "alice@example.com");
  bob = await createTestUser(database.db, "bob@example.com");
});

const post = (overrides: Partial<Post> = {}): Post => ({
  platform: "reddit",
  source: "collected",
  externalId: "p1",
  url: "https://example.com/p1",
  authorHandle: "someone",
  authorFollowers: 100,
  text: "hello",
  mediaType: "text",
  postedAt: new Date("2026-11-26T12:00:00Z"),
  metrics: { likes: 5 },
  ...overrides,
});

const niche = (description: string): NicheProfile => ({
  description,
  keywords: ["k"],
  hashtags: [],
  subreddits: [],
  seedAccounts: [],
  audience: "a",
  voiceNotes: "v",
});

const brief = {
  hook: "h",
  structure: [{ beat: "b", note: "n" }],
  whatToChange: ["c"],
  caption: "cap",
  suggestedPostTime: "Tue",
  metricToWatch: "saves",
  inspiration: { url: "https://example.com/p1", authorHandle: "someone" },
};

const vec = (...head: number[]): number[] => [...head, ...new Array<number>(384 - head.length).fill(0)];

describe("two users sharing one database", () => {
  it("keep separate niches, and each one's versions count from 1", async () => {
    await new DrizzleNicheRepository(database.db, alice).save(niche("alice"), true);
    await new DrizzleNicheRepository(database.db, alice).save(niche("alice again"), true);
    await new DrizzleNicheRepository(database.db, bob).save(niche("bob"), true);
    expect((await new DrizzleNicheRepository(database.db, alice).getApproved())?.description).toBe("alice again");
    expect((await new DrizzleNicheRepository(database.db, bob).getApproved())?.description).toBe("bob");
    const versions = await database.db.execute(sql`SELECT user_id, max(version) AS v FROM niche_profiles GROUP BY user_id`);
    expect(versions.rows.map((r) => Number(r["v"])).sort()).toEqual([1, 2]);
  });

  it("share one stored post but see only the posts in their own pool", async () => {
    const a = new DrizzlePostRepository(database.db, alice);
    const b = new DrizzlePostRepository(database.db, bob);
    const mine = await a.upsert(post({ externalId: "shared" }), { model: "m", vector: vec(1) });
    await a.upsert(post({ externalId: "only-alice" }), { model: "m", vector: vec(1, 1) });
    const theirs = await b.upsert(post({ externalId: "shared" }), null);

    expect(theirs.id).toBe(mine.id);
    const count = await database.db.execute(sql`SELECT count(*)::int AS n FROM posts`);
    expect(count.rows[0]?.["n"]).toBe(2);

    const since = new Date("2026-01-01T00:00:00Z");
    expect((await a.listCollectedSince(since)).map((p) => p.externalId).sort()).toEqual(["only-alice", "shared"]);
    expect((await b.listCollectedSince(since)).map((p) => p.externalId)).toEqual(["shared"]);
    expect(await b.findById((await a.upsert(post({ externalId: "only-alice" }), null)).id)).toBeNull();
    expect((await b.findSimilar(vec(1), "m", 10)).map((p) => p.externalId)).toEqual(["shared"]);
  });

  it("do not see each other's own posts", async () => {
    await new DrizzlePostRepository(database.db, alice).upsert(post({ source: "own", externalId: "mine" }), null);
    expect(await new DrizzlePostRepository(database.db, bob).listRecentOwn(10)).toEqual([]);
    expect(await new DrizzlePostRepository(database.db, alice).listRecentOwn(10)).toHaveLength(1);
  });

  it("keep their own analyses of the same post", async () => {
    const a = new DrizzlePostRepository(database.db, alice);
    const stored = await a.upsert(post(), null);
    await new DrizzleAnalysisRepository(database.db, alice).save({ postId: stored.id, hookType: "a-hook", format: "text", topic: "t", scores: { relevance: 9 } });
    await new DrizzleAnalysisRepository(database.db, bob).save({ postId: stored.id, hookType: "b-hook", format: "text", topic: "t", scores: { relevance: 2 } });
    expect((await new DrizzleAnalysisRepository(database.db, alice).find(stored.id))?.hookType).toBe("a-hook");
    expect((await new DrizzleAnalysisRepository(database.db, bob).find(stored.id))?.hookType).toBe("b-hook");
  });

  it("each get a task for the same day and platform, and cannot read or change the other's", async () => {
    const aPosts = new DrizzlePostRepository(database.db, alice);
    const bPosts = new DrizzlePostRepository(database.db, bob);
    const aSrc = await aPosts.upsert(post(), null);
    const bSrc = await bPosts.upsert(post({ externalId: "p2" }), null);
    const aTasks = new DrizzleTaskRepository(database.db, alice);
    const bTasks = new DrizzleTaskRepository(database.db, bob);
    const aTask = await aTasks.insert({ date: "2026-11-27", platform: "reddit", format: "discussion", sourcePostId: aSrc.id, brief, playbookId: null });
    await bTasks.insert({ date: "2026-11-27", platform: "reddit", format: "discussion", sourcePostId: bSrc.id, brief, playbookId: null });

    expect(await aTasks.listByDate("2026-11-27")).toHaveLength(1);
    expect(await bTasks.findById(aTask.id)).toBeNull();
    expect((await bTasks.listRecent(10)).map((t) => t.id)).not.toContain(aTask.id);
    expect(await bTasks.usedSourcePostIds()).toEqual(new Set([bSrc.id]));

    await bTasks.markSkipped(aTask.id, "not mine");
    expect((await aTasks.findById(aTask.id))?.status).toBe("pending");
    await expect(bTasks.saveOutcome({ taskId: aTask.id, horizon: "24h", lift: 1 })).rejects.toThrow(/does not belong/);
  });

  it("keep their own playbooks, and cannot switch to the other's", async () => {
    const a = new DrizzlePlaybookRepository(database.db, alice);
    const b = new DrizzlePlaybookRepository(database.db, bob);
    const mine = await a.createActive("alice rules", "range");
    await b.createActive("bob rules", "range");
    expect((await a.getActive())?.content).toBe("alice rules");
    expect((await b.getActive())?.content).toBe("bob rules");
    expect(await b.listVersions(10)).toHaveLength(1);
    await expect(b.activate(mine.id)).rejects.toThrow(/does not belong/);
    expect((await a.getActive())?.content).toBe("alice rules");
  });

  it("keep their own spending, and the global total adds both", async () => {
    const run = (cost: number) => ({ platform: "x" as const, startedAt: now, finishedAt: now, status: "ok" as const, itemCount: 1, invalidCount: 0, error: null, costInr: cost });
    const a = new DrizzleCollectorRunRepository(database.db, { now: () => now }, alice);
    const b = new DrizzleCollectorRunRepository(database.db, { now: () => now }, bob);
    await a.record(run(3));
    await b.record(run(4));
    const since = new Date(now.getTime() - 3_600_000);
    expect(await a.spentSince(since)).toBe(3);
    expect(await b.spentSince(since)).toBe(4);
    expect(await a.spentSinceAllUsers(since)).toBe(7);
    expect(await b.latest()).toHaveLength(1);
  });

  it("have no outcomes of the other's", async () => {
    const a = new DrizzlePostRepository(database.db, alice);
    const src = await a.upsert(post(), null);
    const mine = await a.upsert(post({ source: "own", externalId: "mine" }), null);
    const aTasks = new DrizzleTaskRepository(database.db, alice);
    const task = await aTasks.insert({ date: "2026-11-27", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
    await aTasks.markPosted(task.id, mine.id);
    await aTasks.saveOutcome({ taskId: task.id, horizon: "24h", lift: 1 });
    expect(await new DrizzleLearningRepository(database.db, alice).recentOutcomes(10)).toHaveLength(1);
    expect(await new DrizzleLearningRepository(database.db, bob).recentOutcomes(10)).toEqual([]);
    expect(await new DrizzleLearningRepository(database.db, bob).outcomeRows(new Date("2026-01-01T00:00:00Z"))).toEqual([]);
  });
});

describe("DrizzleUserRepository", () => {
  it("creates, finds and updates accounts, and counts the active ones", async () => {
    const repo = new DrizzleUserRepository(database.db, "Asia/Kolkata");
    const created = await repo.create({ email: "c@example.com", name: "C", role: "user", status: "active", authentikId: "sub-c" });
    expect(created).toMatchObject({ email: "c@example.com", timezone: "Asia/Kolkata", role: "user", status: "active", lastSeenAt: null });
    expect((await repo.findByAuthentikId("sub-c"))?.id).toBe(created.id);
    expect((await repo.findByEmail("c@example.com"))?.id).toBe(created.id);
    expect(await repo.findById("00000000-0000-4000-8000-000000000000")).toBeNull();
    const updated = await repo.update(created.id, { status: "suspended", lastSeenAt: now });
    expect(updated).toMatchObject({ status: "suspended", lastSeenAt: now });
    expect(await repo.countActive()).toBe(2);
    expect((await repo.list()).map((u) => u.email)).toContain("c@example.com");
  });

  it("refuses two accounts with one email or one Authentik id", async () => {
    const repo = new DrizzleUserRepository(database.db, "UTC");
    await repo.create({ email: "d@example.com", name: null, role: "user", status: "active", authentikId: "sub-d" });
    await expect(repo.create({ email: "d@example.com", name: null, role: "user", status: "active", authentikId: "sub-x" })).rejects.toThrow();
    await expect(repo.create({ email: "e@example.com", name: null, role: "user", status: "active", authentikId: "sub-d" })).rejects.toThrow();
  });
});

describe("DrizzleApiTokenRepository", () => {
  it("finds a token's owner until it is revoked, and only its owner can revoke it", async () => {
    const repo = new DrizzleApiTokenRepository(database.db);
    const made = await repo.create({ userId: alice, name: "laptop", hash: "h1", prefix: "dbk_abcd" });
    await repo.create({ userId: bob, name: "other", hash: "h2", prefix: "dbk_wxyz" });
    expect(await repo.findOwner("h1")).toEqual({ tokenId: made.id, userId: alice });
    expect(await repo.findOwner("nope")).toBeNull();
    expect((await repo.listForUser(alice)).map((t) => t.name)).toEqual(["laptop"]);

    expect(await repo.revoke(bob, made.id)).toBe(false);
    expect(await repo.findOwner("h1")).not.toBeNull();
    expect(await repo.revoke(alice, made.id)).toBe(true);
    expect(await repo.revoke(alice, made.id)).toBe(false);
    expect(await repo.findOwner("h1")).toBeNull();
    expect(await repo.listForUser(alice)).toEqual([]);
  });

  it("records when a token was used, and refuses a repeated hash", async () => {
    const repo = new DrizzleApiTokenRepository(database.db);
    const made = await repo.create({ userId: alice, name: "a", hash: "same", prefix: "dbk_aaaa" });
    await repo.markUsed(made.id, now);
    expect((await repo.listForUser(alice))[0]?.lastUsedAt).toEqual(now);
    await expect(repo.create({ userId: bob, name: "b", hash: "same", prefix: "dbk_bbbb" })).rejects.toThrow();
  });
});
