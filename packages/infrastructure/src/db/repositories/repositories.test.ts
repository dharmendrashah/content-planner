import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { Post } from "@planner/domain";
import { createTestUser, startTestDatabase, type TestDatabase } from "../testing";
import {
  DrizzleAnalysisRepository,
  DrizzleCollectorRunRepository,
  DrizzleLearningRepository,
  DrizzleNicheRepository,
  DrizzlePlaybookRepository,
  DrizzlePostRepository,
  DrizzleSnapshotRepository,
  DrizzleTaskRepository,
} from "./index";
import { outcomes, playbooks, postAnalyses, tasks } from "../schema";

let database: TestDatabase;
const now = new Date("2026-11-27T12:00:00Z");

beforeAll(async () => {
  database = await startTestDatabase();
});
afterAll(async () => {
  await database.stop();
});
let uid: string;
beforeEach(async () => {
  await database.db.execute(
    sql`TRUNCATE users, posts, niche_profiles, collector_runs, playbooks, tasks, post_metric_snapshots, post_analyses, task_outcomes CASCADE`,
  );
  uid = await createTestUser(database.db);
});

const vec = (...head: number[]): number[] => [...head, ...new Array<number>(384 - head.length).fill(0)];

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

describe("DrizzlePostRepository", () => {
  it("upserts idempotently and keeps an existing embedding when none is supplied", async () => {
    const repo = new DrizzlePostRepository(database.db, uid);
    const first = await repo.upsert(post(), { model: "m", vector: vec(1) });
    const second = await repo.upsert(post({ text: "edited" }), null);
    expect(second.id).toBe(first.id);
    const found = await repo.findById(first.id);
    expect(found?.text).toBe("edited");
    expect(found?.embeddingModel).toBe("m");
    expect(found?.embedding?.[0]).toBeCloseTo(1);
  });

  it("returns the latest snapshot metrics, and snapshots are append-only", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const snaps = new DrizzleSnapshotRepository(database.db);
    const stored = await posts.upsert(post(), null);
    await snaps.append(stored.id, new Date("2026-11-26T13:00:00Z"), { likes: 5 });
    await snaps.append(stored.id, new Date("2026-11-27T10:00:00Z"), { likes: 50, views: 900 });
    const found = await posts.findById(stored.id);
    expect(found?.metrics).toEqual({ likes: 50, views: 900 });
    const count = await database.db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM post_metric_snapshots`);
    expect(count.rows[0]?.n).toBe("2");
  });

  it("lists collected posts since a date, excluding own posts", async () => {
    const repo = new DrizzlePostRepository(database.db, uid);
    await repo.upsert(post({ externalId: "new" }), null);
    await repo.upsert(post({ externalId: "old", postedAt: new Date("2026-10-01T00:00:00Z") }), null);
    await repo.upsert(post({ externalId: "mine", source: "own" }), null);
    const list = await repo.listCollectedSince(new Date("2026-11-01T00:00:00Z"));
    expect(list.map((p) => p.externalId)).toEqual(["new"]);
    const own = await repo.listRecentOwn(10);
    expect(own.map((p) => p.externalId)).toEqual(["mine"]);
  });
});

describe("DrizzleAnalysisRepository", () => {
  it("saves and overwrites an analysis", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleAnalysisRepository(database.db, uid);
    const stored = await posts.upsert(post(), null);
    await repo.save({ postId: stored.id, hookType: "a", format: "f", topic: "t", scores: { nicheFit: 5 } });
    await repo.save({ postId: stored.id, hookType: "b", format: "f", topic: "t", scores: { nicheFit: 6 } });
    const rows = await database.db.execute<{ hook_type: string }>(sql`SELECT hook_type FROM post_analyses`);
    expect(rows.rows).toEqual([{ hook_type: "b" }]);
  });
});

describe("DrizzleNicheRepository", () => {
  const profile = {
    description: "d",
    keywords: ["k"],
    hashtags: [],
    subreddits: [],
    seedAccounts: [],
    audience: "a",
    voiceNotes: "v",
  };
  it("returns null until a profile is approved, then the latest approved", async () => {
    const repo = new DrizzleNicheRepository(database.db, uid);
    await repo.save(profile, false);
    expect(await repo.getApproved()).toBeNull();
    await repo.save({ ...profile, keywords: ["one"] }, true);
    await repo.save({ ...profile, keywords: ["two"] }, true);
    expect((await repo.getApproved())?.keywords).toEqual(["two"]);
  });
});

describe("DrizzleCollectorRunRepository", () => {
  it("treats a platform as healthy only after a recent ok run with items", async () => {
    const repo = new DrizzleCollectorRunRepository(database.db, { now: () => now }, uid);
    const run = (platform: "reddit" | "x" | "tiktok" | "instagram", status: "ok" | "failed", items: number, ageHours: number) =>
      repo.record({
        platform,
        status,
        itemCount: items,
        invalidCount: 0,
        error: null,
        startedAt: new Date(now.getTime() - ageHours * 3_600_000),
        finishedAt: new Date(now.getTime() - ageHours * 3_600_000),
      });
    await run("reddit", "ok", 10, 2);
    await run("x", "failed", 0, 1);
    await run("tiktok", "ok", 0, 1);
    await run("instagram", "ok", 5, 48);
    expect(await repo.healthyPlatforms()).toEqual(new Set(["reddit"]));
  });

  it("uses only the latest run per platform", async () => {
    const repo = new DrizzleCollectorRunRepository(database.db, { now: () => now }, uid);
    const base = { platform: "reddit", itemCount: 5, invalidCount: 0, error: null } as const;
    await repo.record({ ...base, status: "ok", startedAt: new Date(now.getTime() - 7_200_000), finishedAt: new Date(now.getTime() - 7_200_000) });
    await repo.record({ ...base, status: "needs_login", startedAt: new Date(now.getTime() - 3_600_000), finishedAt: new Date(now.getTime() - 3_600_000) });
    expect((await repo.healthyPlatforms()).size).toBe(0);
  });
});

describe("DrizzleTaskRepository", () => {
  const brief = {
    hook: "h",
    structure: [{ beat: "b", note: "n" }],
    whatToChange: ["c"],
    caption: "cap",
    suggestedPostTime: "Tue",
    metricToWatch: "saves",
    inspiration: { url: "https://example.com/p1", authorHandle: "someone" },
  };

  it("stores one task per platform per date and reports used sources", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleTaskRepository(database.db, uid);
    const src = await posts.upsert(post(), null);
    const created = await repo.insert({ date: "2026-11-27", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
    expect(created.status).toBe("pending");
    expect((await repo.listByDate("2026-11-27")).map((t) => t.id)).toEqual([created.id]);
    expect(await repo.usedSourcePostIds()).toEqual(new Set([src.id]));
    await expect(
      repo.insert({ date: "2026-11-27", platform: "reddit", format: "text_post", sourcePostId: src.id, brief, playbookId: null }),
    ).rejects.toThrow();
    const other = await repo.insert({ date: "2026-11-27", platform: "x", format: "thread", sourcePostId: src.id, brief, playbookId: null });
    expect((await repo.listByDate("2026-11-27")).map((t) => t.platform)).toEqual(["reddit", "x"]);
    expect(other.platform).toBe("x");
    expect(await repo.listByDate("2026-11-28")).toEqual([]);
  });

  it("builds arm stats for every platform/format, rewarding by outcome", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleTaskRepository(database.db, uid);
    const src = await posts.upsert(post(), null);
    const t = await repo.insert({ date: "2026-11-20", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
    await database.db.update(tasks).set({ status: "measured" });
    await database.db.insert(outcomes).values({ taskId: t.id, horizon: "72h", lift: 2 });
    const stats = await repo.armStats();
    const reddit = stats.find((s) => s.arm.platform === "reddit" && s.arm.format === "discussion");
    expect(reddit?.pulls).toBe(1);
    expect(reddit?.totalReward).toBeCloseTo(1 / (1 + Math.exp(-2)));
    expect(stats.find((s) => s.arm.platform === "tiktok")?.pulls).toBe(0);
    expect(stats.length).toBeGreaterThan(10);
  });

  it("counts a posted task without an outcome as one neutral pull", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleTaskRepository(database.db, uid);
    const src = await posts.upsert(post(), null);
    await repo.insert({ date: "2026-11-21", platform: "x", format: "thread", sourcePostId: src.id, brief, playbookId: null });
    await database.db.update(tasks).set({ status: "posted" });
    const x = (await repo.armStats()).find((s) => s.arm.platform === "x" && s.arm.format === "thread");
    expect(x).toMatchObject({ pulls: 1, totalReward: 0.5 });
  });
});

describe("DrizzlePlaybookRepository", () => {
  it("returns the active playbook", async () => {
    const repo = new DrizzlePlaybookRepository(database.db, uid);
    expect(await repo.getActive()).toBeNull();
    await database.db.insert(playbooks).values([
      { userId: uid, version: 1, content: "old", active: false },
      { userId: uid, version: 2, content: "current", active: true },
    ]);
    expect((await repo.getActive())?.content).toBe("current");
  });
});

describe("DrizzlePostRepository.findSimilar", () => {
  it("returns nearest posts of the same model, optionally filtered by platform", async () => {
    const repo = new DrizzlePostRepository(database.db, uid);
    await repo.upsert(post({ externalId: "n1", text: "near" }), { model: "m", vector: vec(1, 0.1) });
    await repo.upsert(post({ externalId: "f1", text: "far" }), { model: "m", vector: vec(0, 1) });
    await repo.upsert(post({ externalId: "o1", text: "other model" }), { model: "other", vector: vec(1, 0) });
    await repo.upsert(post({ externalId: "x1", platform: "x", text: "on x" }), { model: "m", vector: vec(1, 0.2) });
    const all = await repo.findSimilar(vec(1, 0), "m", 10);
    expect(all.map((p) => p.externalId)).toEqual(["n1", "x1", "f1"]);
    const reddit = await repo.findSimilar(vec(1, 0), "m", 10, "reddit");
    expect(reddit.map((p) => p.externalId)).toEqual(["n1", "f1"]);
  });
});

describe("task lifecycle and learning", () => {
  const brief = {
    hook: "h",
    structure: [{ beat: "b", note: "n" }],
    whatToChange: ["c"],
    caption: "cap",
    suggestedPostTime: "Tue",
    metricToWatch: "saves",
    inspiration: { url: "https://example.com/p1", authorHandle: "someone" },
  };

  it("moves a task through posted, outcome and learned, and exposes outcome rows with source features", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleTaskRepository(database.db, uid);
    const learning = new DrizzleLearningRepository(database.db, uid);
    const src = await posts.upsert(post(), null);
    const mine = await posts.upsert(post({ source: "own", externalId: "mine" }), null);
    await database.db.insert(postAnalyses).values({ userId: uid, postId: src.id, hookType: "contrarian", format: "text", topic: "shipping", scores: {} });
    const task = await repo.insert({ date: "2026-11-22", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });

    await repo.markPosted(task.id, mine.id);
    expect((await repo.findById(task.id))?.publishedPostId).toBe(mine.id);
    await repo.saveOutcome({ taskId: task.id, horizon: "72h", lift: 1.5 });
    await repo.saveOutcome({ taskId: task.id, horizon: "72h", lift: 1.7 });
    await repo.setStatus(task.id, "measured");

    const rows = await learning.outcomeRows(new Date("2026-01-01T00:00:00Z"));
    expect(rows).toEqual([
      { taskId: task.id, platform: "reddit", format: "discussion", hookType: "contrarian", topic: "shipping", lift: 1.7 },
    ]);

    await learning.markLearned([task.id]);
    expect((await repo.findById(task.id))?.status).toBe("learned");
    expect((await repo.listRecent(5)).map((t) => t.id)).toEqual([task.id]);
  });

  it("stores sample posts with the brief without touching the rest of it, and keeps the mechanism with the analysis", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleTaskRepository(database.db, uid);
    const analyses = new DrizzleAnalysisRepository(database.db, uid);
    const src = await posts.upsert(post({ externalId: "sm1" }), null);
    const task = await repo.insert({ date: "2026-11-24", platform: "x", format: "text_post", sourcePostId: src.id, brief, playbookId: null });
    expect((await repo.findById(task.id))?.brief.samples).toBeUndefined();

    await repo.saveSamples(task.id, [{ angle: "contrarian", text: "Post one." }, { angle: "checklist", text: "Post two." }]);
    const reloaded = await repo.findById(task.id);
    expect(reloaded?.brief.samples).toEqual([{ angle: "contrarian", text: "Post one." }, { angle: "checklist", text: "Post two." }]);
    expect(reloaded?.brief.hook).toBe("h");
    await repo.saveSamples(task.id, [{ angle: "new", text: "Only one." }]);
    expect((await repo.findById(task.id))?.brief.samples).toEqual([{ angle: "new", text: "Only one." }]);

    await analyses.save({ postId: src.id, hookType: "contrarian", format: "text", topic: "deliverability", mechanism: "Opens with a claim, then proves it.", scores: { relevance: 8 } });
    expect(await analyses.find(src.id)).toMatchObject({ mechanism: "Opens with a claim, then proves it.", scores: { relevance: 8 } });
  });

  it("adds up what collection cost within a time window", async () => {
    const runs = new DrizzleCollectorRunRepository(database.db, { now: () => now }, uid);
    const run = (hoursAgo: number, costInr: number) => {
      const at = new Date(now.getTime() - hoursAgo * 3_600_000);
      return runs.record({ platform: "reddit", startedAt: at, finishedAt: at, status: "ok", itemCount: 1, invalidCount: 0, error: null, costInr });
    };
    await run(2, 2.5);
    await run(10, 1.25);
    await run(30, 40);
    expect(await runs.spentSince(new Date(now.getTime() - 24 * 3_600_000))).toBeCloseTo(3.75, 2);
    expect(await runs.spentSince(new Date(now.getTime() + 1000))).toBe(0);
    expect((await runs.latest())[0]?.costInr).toBeCloseTo(2.5, 2);
  });

  it("records a skip reason", async () => {
    const posts = new DrizzlePostRepository(database.db, uid);
    const repo = new DrizzleTaskRepository(database.db, uid);
    const src = await posts.upsert(post(), null);
    const task = await repo.insert({ date: "2026-11-23", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
    await repo.markSkipped(task.id, "travelling");
    expect(await repo.findById(task.id)).toMatchObject({ status: "skipped", skipReason: "travelling" });
  });
});

describe("read models for the UI", () => {
  it("returns the latest run per platform, the stored analysis and recent outcomes", async () => {
    const runs = new DrizzleCollectorRunRepository(database.db, { now: () => now }, uid);
    const base = { itemCount: 1, invalidCount: 0, error: null } as const;
    const at = (h: number) => new Date(now.getTime() - h * 3_600_000);
    await runs.record({ ...base, platform: "reddit", status: "failed", startedAt: at(5), finishedAt: at(5) });
    await runs.record({ ...base, platform: "reddit", status: "ok", startedAt: at(1), finishedAt: at(1) });
    await runs.record({ ...base, platform: "x", status: "needs_login", startedAt: at(2), finishedAt: at(2) });
    const latest = await runs.latest();
    expect(Object.fromEntries(latest.map((r) => [r.platform, r.status]))).toEqual({ reddit: "ok", x: "needs_login" });

    const posts = new DrizzlePostRepository(database.db, uid);
    const analyses = new DrizzleAnalysisRepository(database.db, uid);
    const tasksRepo = new DrizzleTaskRepository(database.db, uid);
    const learning = new DrizzleLearningRepository(database.db, uid);
    const src = await posts.upsert(post(), null);
    expect(await analyses.find(src.id)).toBeNull();
    await analyses.save({ postId: src.id, hookType: "contrarian", format: "text", topic: "shipping", scores: { nicheFit: 8 } });
    expect(await analyses.find(src.id)).toMatchObject({ hookType: "contrarian", scores: { nicheFit: 8 } });

    const brief = { hook: "h", structure: [{ beat: "b", note: "n" }], whatToChange: ["c"], caption: "c", suggestedPostTime: "t", metricToWatch: "m", inspiration: { url: "https://example.com/p1", authorHandle: "a" } };
    const task = await tasksRepo.insert({ date: "2026-11-25", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
    await tasksRepo.saveOutcome({ taskId: task.id, horizon: "24h", lift: 0.4 });
    const recent = await learning.recentOutcomes(5);
    expect(recent).toEqual([{ taskId: task.id, date: "2026-11-25", platform: "reddit", format: "discussion", horizon: "24h", lift: 0.4 }]);
  });
});

describe("DrizzlePlaybookRepository versions", () => {
  it("creates new active versions, deactivating the old, and can re-activate one", async () => {
    const repo = new DrizzlePlaybookRepository(database.db, uid);
    const first = await repo.createActive("v1 rules", "a..b");
    const second = await repo.createActive("v2 rules", "b..c");
    expect((await repo.getActive())?.id).toBe(second.id);
    const versions = await repo.listVersions(5);
    expect(versions.map((v) => [v.version, v.active])).toEqual([[2, true], [1, false]]);
    await repo.activate(first.id);
    expect((await repo.getActive())?.content).toBe("v1 rules");
  });
});
