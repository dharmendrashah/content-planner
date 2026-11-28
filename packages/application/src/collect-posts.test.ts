import { describe, expect, it } from "vitest";
import { CollectPosts, NoApprovedNicheError } from "./collect-posts";
import {
  FakeEmbedder,
  FixedClock,
  InMemoryNiche,
  InMemoryPosts,
  InMemoryRuns,
  InMemorySnapshots,
  ScriptedCollector,
  makePost,
  niche,
} from "./testing/fakes";

const NOW = new Date("2026-11-27T12:00:00Z");

const setup = (collectors: ScriptedCollector[], approved = true, extra: Partial<ConstructorParameters<typeof CollectPosts>[0]> = {}) => {
  const posts = new InMemoryPosts();
  const snapshots = new InMemorySnapshots();
  const runs = new InMemoryRuns();
  const embedder = new FakeEmbedder();
  const useCase = new CollectPosts({
    collectors,
    posts,
    snapshots,
    runs,
    niche: new InMemoryNiche(approved ? niche : null),
    embedder,
    clock: new FixedClock(NOW),
    ...extra,
  });
  return { useCase, posts, snapshots, runs, embedder };
};

describe("CollectPosts", () => {
  it("refuses to run without an approved niche", async () => {
    const { useCase } = setup([], false);
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoApprovedNicheError);
  });

  it("stores posts with embeddings and a metric snapshot, and records a run", async () => {
    const reddit = new ScriptedCollector("reddit", {
      status: "ok",
      posts: [makePost({ externalId: "a" }), makePost({ externalId: "b" })],
      invalidCount: 1,
    });
    const { useCase, posts, snapshots, runs, embedder } = setup([reddit]);

    const result = await useCase.execute();

    expect(posts.items.size).toBe(2);
    expect([...posts.items.values()].every((p) => p.embeddingModel === "fake-model")).toBe(true);
    expect(snapshots.rows).toHaveLength(2);
    expect(embedder.calls).toHaveLength(1);
    expect(runs.runs[0]).toMatchObject({ platform: "reddit", status: "ok", itemCount: 2, invalidCount: 1 });
    expect(result).toHaveLength(1);
  });

  it("keeps going when one collector throws", async () => {
    const broken = new ScriptedCollector("x", new Error("boom"));
    const reddit = new ScriptedCollector("reddit", { status: "ok", posts: [makePost()], invalidCount: 0 });
    const { useCase, runs, posts } = setup([broken, reddit]);

    await useCase.execute();

    expect(posts.items.size).toBe(1);
    const byPlatform = Object.fromEntries(runs.runs.map((r) => [r.platform, r]));
    expect(byPlatform["x"]).toMatchObject({ status: "failed", error: "boom", itemCount: 0 });
    expect(byPlatform["reddit"]?.status).toBe("ok");
  });

  it("records needs_login without retrying", async () => {
    const instagram = new ScriptedCollector("instagram", { status: "needs_login", posts: [], invalidCount: 0 });
    const { useCase, runs } = setup([instagram]);
    await useCase.execute();
    expect(instagram.calls).toBe(1);
    expect(runs.runs[0]?.status).toBe("needs_login");
  });

  it("can run a single platform", async () => {
    const reddit = new ScriptedCollector("reddit", { status: "ok", posts: [], invalidCount: 0 });
    const x = new ScriptedCollector("x", { status: "ok", posts: [], invalidCount: 0 });
    const { useCase } = setup([reddit, x]);
    await useCase.execute("x");
    expect(reddit.calls).toBe(0);
    expect(x.calls).toBe(1);
  });

  it("marks the run failed when embedding fails", async () => {
    const reddit = new ScriptedCollector("reddit", { status: "ok", posts: [makePost()], invalidCount: 0 });
    const { useCase, runs, embedder } = setup([reddit]);
    embedder.embed = () => Promise.reject(new Error("embedding service down"));
    await useCase.execute();
    expect(runs.runs[0]).toMatchObject({ status: "failed", error: "embedding service down" });
  });

  describe("limits and budget", () => {
    const empty = { status: "ok" as const, posts: [], invalidCount: 0 };
    const spend = (runs: InMemoryRuns, hoursAgo: number, costInr: number) =>
      runs.record({ platform: "x", startedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000), finishedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000), status: "ok", itemCount: 1, invalidCount: 0, error: null, costInr });

    it("gives each platform its own limit, and the default to the rest", async () => {
      const reddit = new ScriptedCollector("reddit", empty);
      const x = new ScriptedCollector("x", empty);
      const linkedin = new ScriptedCollector("linkedin", empty);
      const { useCase } = setup([reddit, x, linkedin], true, { limitPerPlatform: { reddit: 5, x: 20 } });
      await useCase.execute();
      expect([reddit.limits, x.limits, linkedin.limits]).toEqual([[5], [20], [50]]);
    });

    it("still accepts one number for every platform", async () => {
      const reddit = new ScriptedCollector("reddit", empty);
      const { useCase } = setup([reddit], true, { limitPerPlatform: 7 });
      await useCase.execute();
      expect(reddit.limits).toEqual([7]);
    });

    it("records what a collection cost on its run", async () => {
      const reddit = new ScriptedCollector("reddit", { ...empty, costInr: 2.5 });
      const { useCase, runs } = setup([reddit]);
      await useCase.execute();
      expect(runs.runs[0]?.costInr).toBe(2.5);
    });

    it("collects nothing, and says why, once the last 24 hours have used the budget", async () => {
      const reddit = new ScriptedCollector("reddit", empty, 0.5);
      const { useCase, runs } = setup([reddit], true, { dailyBudgetInr: 10, limitPerPlatform: 5 });
      await spend(runs, 3, 10);
      const result = await useCase.execute();
      expect(reddit.calls).toBe(0);
      expect(result[0]).toMatchObject({ platform: "reddit", status: "budget_reached", itemCount: 0 });
      expect(result[0]?.error).toContain("10");
    });

    it("runs only the platforms that still fit, in order", async () => {
      const reddit = new ScriptedCollector("reddit", empty, 0.5); // 5 records, up to 2.5 rupees
      const x = new ScriptedCollector("x", empty, 0.06); // 20 records, up to 1.2 rupees
      const { useCase } = setup([reddit, x], true, { dailyBudgetInr: 3, limitPerPlatform: { reddit: 5, x: 20 } });
      const result = await useCase.execute();
      expect(reddit.calls).toBe(1);
      expect(x.calls).toBe(0);
      expect(result.map((r) => [r.platform, r.status])).toEqual([["reddit", "ok"], ["x", "budget_reached"]]);
    });

    it("stops everyone once all users together have used the global budget, even if this user has room", async () => {
      const reddit = new ScriptedCollector("reddit", empty, 0.5);
      const { useCase, runs } = setup([reddit], true, { dailyBudgetInr: 10, globalDailyBudgetInr: 100, limitPerPlatform: 5 });
      runs.otherUsersSpentInr = 99;
      const result = await useCase.execute();
      expect(reddit.calls).toBe(0);
      expect(result[0]).toMatchObject({ status: "budget_reached" });
      expect(result[0]?.error).toContain("all users");
    });

    it("counts only the last 24 hours, so yesterday's spending does not block today", async () => {
      const reddit = new ScriptedCollector("reddit", empty, 0.5);
      const { useCase, runs } = setup([reddit], true, { dailyBudgetInr: 10, limitPerPlatform: 5 });
      await spend(runs, 30, 50);
      await useCase.execute();
      expect(reddit.calls).toBe(1);
    });

    it("does not limit collectors that cost nothing, and does nothing special without a budget", async () => {
      const free = new ScriptedCollector("x", empty);
      const { useCase, runs } = setup([free], true, { dailyBudgetInr: 1 });
      await spend(runs, 1, 99);
      await useCase.execute();
      expect(free.calls).toBe(1);

      const paid = new ScriptedCollector("reddit", empty, 0.5);
      const unlimited = setup([paid]);
      await spend(unlimited.runs, 1, 999);
      await unlimited.useCase.execute();
      expect(paid.calls).toBe(1);
    });
  });
});
