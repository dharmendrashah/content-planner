import { describe, expect, it } from "vitest";
import { createRng } from "@planner/domain";
import {
  BuildDailyTask,
  NoHealthyPlatformError,
  type Ranker,
} from "./build-daily-task";
import { NoApprovedNicheError } from "./collect-posts";
import { BriefTooCloseError } from "./errors";
import type { Candidate } from "./rank-posts";
import type { StoredPost } from "./ports";
import {
  FakeEnricher,
  FixedClock,
  InMemoryNiche,
  InMemoryPlaybooks,
  InMemoryRuns,
  InMemoryTasks,
  ScriptedLlm,
  makePost,
  niche,
} from "./testing/fakes";

const source = (id: string, platform: StoredPost["platform"] = "reddit", text = "Shipping fast beats planning forever"): StoredPost => ({
  ...makePost({ platform, externalId: id, text, url: `https://example.com/${id}`, authorHandle: "creator" }),
  id,
  embedding: null,
  embeddingModel: null,
});

const brief = (overrides: Record<string, unknown> = {}) => ({
  hook: "I stopped planning and started shipping",
  structure: [
    { beat: "Hook", note: "Open with the claim" },
    { beat: "Proof", note: "Show one real number" },
    { beat: "Ask", note: "End on a question" },
  ],
  whatToChange: ["Use your own numbers"],
  caption: "Ship first.",
  suggestedPostTime: "Tuesday 09:00",
  metricToWatch: "comments",
  inspiration: { url: "https://x.test", authorHandle: "x" },
  ...overrides,
});

const clock = new FixedClock(new Date("2026-11-27T12:00:00Z"));

const ranker = (byPlatform: Partial<Record<string, StoredPost[]>>): Ranker => ({
  execute: (platforms) =>
    Promise.resolve(
      (byPlatform[platforms?.[0] ?? ""] ?? []).map((post): Candidate => ({ post, score: 1 })),
    ),
});

const build = (opts: {
  llm: ScriptedLlm;
  ranker: Ranker;
  healthy?: Parameters<typeof InMemoryRuns.prototype.healthyPlatforms> extends [] ? ConstructorParameters<typeof InMemoryRuns>[0] : never;
  tasks?: InMemoryTasks;
  niche?: InMemoryNiche;
}) => {
  const tasks = opts.tasks ?? new InMemoryTasks([{ arm: { platform: "reddit", format: "discussion" }, pulls: 3, totalReward: 2 }]);
  return {
    tasks,
    useCase: new BuildDailyTask({
      tasks,
      runs: new InMemoryRuns(opts.healthy ?? ["reddit"]),
      niche: opts.niche ?? new InMemoryNiche(niche),
      playbooks: new InMemoryPlaybooks({ id: "pb-1", content: "Contrarian hooks win." }),
      ranker: opts.ranker,
      enricher: new FakeEnricher({ fullText: "Shipping fast beats planning forever", topComments: ["agreed"], transcript: null }),
      llm: opts.llm,
      rng: createRng(1),
      clock,
      explorationFloor: 0,
    }),
  };
};

describe("BuildDailyTask", () => {
  it("creates one pending task with a validated brief and the playbook version", async () => {
    const { useCase, tasks } = build({ llm: new ScriptedLlm([brief()]), ranker: ranker({ reddit: [source("s1")] }) });

    const task = await useCase.execute();

    expect(task).toMatchObject({ date: "2026-11-27", platform: "reddit", format: "discussion", sourcePostId: "s1", status: "pending", playbookId: "pb-1" });
    expect(task.brief.inspiration).toEqual({ url: "https://example.com/s1", authorHandle: "creator" });
    expect(tasks.tasks).toHaveLength(1);
  });

  it("is idempotent for the same day", async () => {
    const llm = new ScriptedLlm([brief()]);
    const { useCase, tasks } = build({ llm, ranker: ranker({ reddit: [source("s1")] }) });
    const first = await useCase.execute();
    const second = await useCase.execute();
    expect(second.id).toBe(first.id);
    expect(tasks.tasks).toHaveLength(1);
  });

  it("skips sources that were already used", async () => {
    const tasks = new InMemoryTasks([{ arm: { platform: "reddit", format: "discussion" }, pulls: 1, totalReward: 1 }], ["s1"]);
    const { useCase } = build({ llm: new ScriptedLlm([brief()]), ranker: ranker({ reddit: [source("s1"), source("s2")] }), tasks });
    expect((await useCase.execute()).sourcePostId).toBe("s2");
  });

  it("falls back to another platform when the chosen one has no candidates", async () => {
    const tasks = new InMemoryTasks([
      { arm: { platform: "reddit", format: "discussion" }, pulls: 5, totalReward: 5 },
      { arm: { platform: "x", format: "thread" }, pulls: 5, totalReward: 1 },
    ]);
    const { useCase } = build({
      llm: new ScriptedLlm([brief()]),
      ranker: ranker({ reddit: [], x: [source("x1", "x")] }),
      healthy: ["reddit", "x"],
      tasks,
    });
    expect((await useCase.execute()).platform).toBe("x");
  });

  it("throws when no platform is healthy", async () => {
    const { useCase } = build({ llm: new ScriptedLlm([]), ranker: ranker({}), healthy: [] });
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoHealthyPlatformError);
  });

  it("throws when every healthy platform is out of candidates", async () => {
    const { useCase } = build({ llm: new ScriptedLlm([]), ranker: ranker({ reddit: [] }) });
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoHealthyPlatformError);
  });

  it("requires an approved niche", async () => {
    const { useCase } = build({ llm: new ScriptedLlm([]), ranker: ranker({}), niche: new InMemoryNiche(null) });
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoApprovedNicheError);
  });

  it("retries once when the brief copies the source, then succeeds", async () => {
    const llm = new ScriptedLlm([
      brief({ hook: "Shipping fast beats planning forever and everyone knows it is true today" }),
      brief(),
    ]);
    const { useCase } = build({
      llm,
      ranker: ranker({ reddit: [source("s1", "reddit", "Shipping fast beats planning forever and everyone knows it is true today")] }),
    });
    await useCase.execute();
    expect(llm.prompts).toHaveLength(2);
    expect(llm.prompts[1]).toContain("repeated");
  });

  it("fails when the brief still copies the source after a retry", async () => {
    const copied = brief({ hook: "Shipping fast beats planning forever and everyone knows it is true today" });
    const { useCase, tasks } = build({
      llm: new ScriptedLlm([copied, copied]),
      ranker: ranker({ reddit: [source("s1", "reddit", "Shipping fast beats planning forever and everyone knows it is true today")] }),
    });
    await expect(useCase.execute()).rejects.toBeInstanceOf(BriefTooCloseError);
    expect(tasks.tasks).toHaveLength(0);
  });

  it("still builds the brief when enrichment fails", async () => {
    const { tasks } = build({ llm: new ScriptedLlm([brief()]), ranker: ranker({ reddit: [source("s1")] }) });
    const useCase = new BuildDailyTask({
      tasks,
      runs: new InMemoryRuns(["reddit"]),
      niche: new InMemoryNiche(niche),
      playbooks: new InMemoryPlaybooks(null),
      ranker: ranker({ reddit: [source("s1")] }),
      enricher: new FakeEnricher(new Error("page blocked")),
      llm: new ScriptedLlm([brief()]),
      rng: createRng(1),
      clock,
      explorationFloor: 0,
    });
    const task = await useCase.execute();
    expect(task.playbookId).toBeNull();
  });
});
