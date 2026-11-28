import { describe, expect, it } from "vitest";
import { PLATFORMS, type Platform } from "@planner/domain";
import { CatchUpDaily } from "./catch-up-daily";
import { InMemoryRuns, InMemoryTasks, FixedClock } from "./testing/fakes";

const at = (iso: string) => new FixedClock(new Date(iso));
// 06:00 IST on 28 Nov is 00:30 UTC.
const IST = "Asia/Kolkata";

const setup = async (opts: { now: string; tasksToday?: Platform[]; fresh?: Platform[]; noNiche?: boolean }) => {
  const tasks = new InMemoryTasks();
  for (const platform of opts.tasksToday ?? []) {
    await tasks.insert({ date: "2026-11-28", platform, format: "text_post", sourcePostId: "p", brief: {} as never, playbookId: null });
  }
  const now = new Date(opts.now);
  const runs = new InMemoryRuns([]);
  for (const platform of PLATFORMS) {
    const finishedAt = new Date(now.getTime() - ((opts.fresh ?? []).includes(platform) ? 3 : 30) * 3_600_000);
    await runs.record({ platform, startedAt: finishedAt, finishedAt, status: "ok", itemCount: 5, invalidCount: 0, error: null });
  }
  const calls: string[] = [];
  const useCase = new CatchUpDaily({
    tasks,
    runs,
    clock: at(opts.now),
    timezone: IST,
    collect: (platform) => {
      calls.push(`collect:${platform}`);
      return Promise.resolve();
    },
    build: () => {
      calls.push("build");
      if (opts.noNiche) return Promise.reject(new Error("niche"));
      return Promise.resolve();
    },
  });
  return { useCase, calls };
};

describe("CatchUpDaily", () => {
  it("does nothing before the build time, or inside the grace period that lets the scheduled jobs run first", async () => {
    expect((await (await setup({ now: "2026-11-28T00:00:00Z" })).useCase.execute()).ran).toBe(false); // 05:30 IST
    const grace = await setup({ now: "2026-11-28T00:40:00Z" }); // 06:10 IST
    expect((await grace.useCase.execute()).ran).toBe(false);
    expect(grace.calls).toEqual([]);
  });

  it("does nothing when today's tasks already exist", async () => {
    const { useCase, calls } = await setup({ now: "2026-11-28T05:00:00Z", tasksToday: ["x"] });
    expect((await useCase.execute()).ran).toBe(false);
    expect(calls).toEqual([]);
  });

  it("after a missed 06:00 it collects only stale platforms, then builds", async () => {
    const { useCase, calls } = await setup({ now: "2026-11-28T05:16:00Z", fresh: ["x", "reddit"] }); // 10:46 IST, as after a laptop sleep
    const result = await useCase.execute();
    expect(result.ran).toBe(true);
    expect(result.collected.sort()).toEqual(PLATFORMS.filter((p) => p !== "x" && p !== "reddit").sort());
    expect(calls.at(-1)).toBe("build");
    expect(calls).not.toContain("collect:x");
    expect(calls.filter((c) => c.startsWith("collect:"))).toHaveLength(5);
  });

  it("collects a platform that has never run", async () => {
    const tasks = new InMemoryTasks();
    const calls: string[] = [];
    const useCase = new CatchUpDaily({
      tasks, runs: new InMemoryRuns([]), clock: at("2026-11-28T05:16:00Z"), timezone: IST,
      collect: (p) => { calls.push(p); return Promise.resolve(); },
      build: () => Promise.resolve(),
    });
    await useCase.execute();
    expect(calls).toHaveLength(PLATFORMS.length);
  });

  it("keeps going when one platform fails to collect, and still builds", async () => {
    const { calls } = await setup({ now: "2026-11-28T05:16:00Z", fresh: [] });
    const tasks = new InMemoryTasks();
    const seen: string[] = [];
    const useCase = new CatchUpDaily({
      tasks, runs: new InMemoryRuns([]), clock: at("2026-11-28T05:16:00Z"), timezone: IST,
      collect: (p) => (p === "x" ? Promise.reject(new Error("blocked")) : (seen.push(p), Promise.resolve())),
      build: () => (seen.push("build"), Promise.resolve()),
    });
    const result = await useCase.execute();
    expect(result.failed).toEqual(["x"]);
    expect(seen.at(-1)).toBe("build");
    expect(calls).toEqual([]);
  });

  it("never runs twice at once", async () => {
    const tasks = new InMemoryTasks();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let builds = 0;
    const useCase = new CatchUpDaily({
      tasks, runs: new InMemoryRuns([]), clock: at("2026-11-28T05:16:00Z"), timezone: IST,
      collect: () => gate,
      build: () => { builds++; return Promise.resolve(); },
    });
    const first = useCase.execute();
    expect((await useCase.execute()).ran).toBe(false);
    release();
    await first;
    expect(builds).toBe(1);
  });

  it("uses the local date, so the day rolls over at local midnight, not UTC midnight", async () => {
    const tasks = new InMemoryTasks();
    await tasks.insert({ date: "2026-11-27", platform: "x", format: "text_post", sourcePostId: "p", brief: {} as never, playbookId: null });
    const calls: string[] = [];
    const useCase = new CatchUpDaily({
      tasks, runs: new InMemoryRuns([]), clock: at("2026-11-28T05:16:00Z"), timezone: IST,
      collect: () => Promise.resolve(),
      build: () => { calls.push("build"); return Promise.resolve(); },
    });
    await useCase.execute();
    expect(calls).toEqual(["build"]);
  });

  it("can start collecting before the build is due, then builds once it is", async () => {
    const tasks = new InMemoryTasks();
    const runs = new InMemoryRuns([]);
    const calls: string[] = [];
    const make = (iso: string) =>
      new CatchUpDaily({
        tasks, runs, clock: at(iso), timezone: IST,
        buildAtMinutes: 360, graceMinutes: 0, collectAtMinutes: 300,
        collect: (p) => {
          calls.push(`collect:${p}`);
          const finishedAt = new Date(iso);
          return runs.record({ platform: p, startedAt: finishedAt, finishedAt, status: "ok", itemCount: 1, invalidCount: 0, error: null });
        },
        build: () => { calls.push("build"); return Promise.resolve(); },
      });

    expect((await make("2026-11-27T22:50:00Z").execute()).ran).toBe(false); // 04:20 IST
    const early = await make("2026-11-27T23:35:00Z").execute(); // 05:05 IST
    expect(early.collected).toHaveLength(PLATFORMS.length);
    expect(calls).not.toContain("build");

    calls.length = 0;
    await make("2026-11-28T00:30:00Z").execute(); // 06:00 IST, collection already ran
    expect(calls).toEqual(["build"]);
  });
});
