import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { Post } from "@planner/domain";
import { startTestDatabase, type TestDatabase } from "../testing";
import {
  DrizzleAnalysisRepository,
  DrizzleCollectorRunRepository,
  DrizzleNicheRepository,
  DrizzlePlaybookRepository,
  DrizzlePostRepository,
  DrizzleSnapshotRepository,
  DrizzleTaskRepository,
} from "./index";
import { outcomes, playbooks, tasks } from "../schema";

let database: TestDatabase;
const now = new Date("2026-11-27T12:00:00Z");

beforeAll(async () => {
  database = await startTestDatabase();
});
afterAll(async () => {
  await database.stop();
});
beforeEach(async () => {
  await database.db.execute(
    sql`TRUNCATE posts, niche_profiles, collector_runs, playbooks, tasks, post_metric_snapshots, post_analyses, task_outcomes CASCADE`,
  );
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
    const repo = new DrizzlePostRepository(database.db);
    const first = await repo.upsert(post(), { model: "m", vector: vec(1) });
    const second = await repo.upsert(post({ text: "edited" }), null);
    expect(second.id).toBe(first.id);
    const found = await repo.findById(first.id);
    expect(found?.text).toBe("edited");
    expect(found?.embeddingModel).toBe("m");
    expect(found?.embedding?.[0]).toBeCloseTo(1);
  });

  it("returns the latest snapshot metrics, and snapshots are append-only", async () => {
    const posts = new DrizzlePostRepository(database.db);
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
    const repo = new DrizzlePostRepository(database.db);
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
    const posts = new DrizzlePostRepository(database.db);
    const repo = new DrizzleAnalysisRepository(database.db);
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
    const repo = new DrizzleNicheRepository(database.db);
    await repo.save(profile, false);
    expect(await repo.getApproved()).toBeNull();
    await repo.save({ ...profile, keywords: ["one"] }, true);
    await repo.save({ ...profile, keywords: ["two"] }, true);
    expect((await repo.getApproved())?.keywords).toEqual(["two"]);
  });
});

describe("DrizzleCollectorRunRepository", () => {
  it("treats a platform as healthy only after a recent ok run with items", async () => {
    const repo = new DrizzleCollectorRunRepository(database.db, { now: () => now });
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
    const repo = new DrizzleCollectorRunRepository(database.db, { now: () => now });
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

  it("stores a task once per date and reports used sources", async () => {
    const posts = new DrizzlePostRepository(database.db);
    const repo = new DrizzleTaskRepository(database.db);
    const src = await posts.upsert(post(), null);
    const created = await repo.insert({ date: "2026-11-27", platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
    expect(created.status).toBe("pending");
    expect((await repo.findByDate("2026-11-27"))?.id).toBe(created.id);
    expect(await repo.usedSourcePostIds()).toEqual(new Set([src.id]));
    await expect(
      repo.insert({ date: "2026-11-27", platform: "x", format: "thread", sourcePostId: src.id, brief, playbookId: null }),
    ).rejects.toThrow();
  });

  it("builds arm stats for every platform/format, rewarding by outcome", async () => {
    const posts = new DrizzlePostRepository(database.db);
    const repo = new DrizzleTaskRepository(database.db);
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
    const posts = new DrizzlePostRepository(database.db);
    const repo = new DrizzleTaskRepository(database.db);
    const src = await posts.upsert(post(), null);
    await repo.insert({ date: "2026-11-21", platform: "x", format: "thread", sourcePostId: src.id, brief, playbookId: null });
    await database.db.update(tasks).set({ status: "posted" });
    const x = (await repo.armStats()).find((s) => s.arm.platform === "x" && s.arm.format === "thread");
    expect(x).toMatchObject({ pulls: 1, totalReward: 0.5 });
  });
});

describe("DrizzlePlaybookRepository", () => {
  it("returns the active playbook", async () => {
    const repo = new DrizzlePlaybookRepository(database.db);
    expect(await repo.getActive()).toBeNull();
    await database.db.insert(playbooks).values([
      { version: 1, content: "old", active: false },
      { version: 2, content: "current", active: true },
    ]);
    expect((await repo.getActive())?.content).toBe("current");
  });
});
