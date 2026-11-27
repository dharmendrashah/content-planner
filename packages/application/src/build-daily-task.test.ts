import { describe, expect, it } from "vitest";
import { type ArmStats, PLATFORMS, type Platform, createRng } from "@planner/domain";
import { z } from "zod";
import { BuildDailyTask, type Ranker } from "./build-daily-task";
import { NoApprovedNicheError } from "./collect-posts";
import { BriefTooCloseError } from "./errors";
import type { SampleMaker } from "./generate-samples";
import type { GenerateObjectOptions, LlmClient, StoredPost } from "./ports";
import type { Candidate } from "./rank-posts";
import {
  FakeEnricher,
  FixedClock,
  InMemoryNiche,
  InMemoryPlaybooks,
  InMemoryRuns,
  InMemoryTasks,
  makePost,
  niche,
} from "./testing/fakes";

const source = (id: string, platform: Platform, text = "Shipping fast beats planning forever"): StoredPost => ({
  ...makePost({ platform, externalId: id, text, url: `https://example.com/${id}`, authorHandle: `creator-${platform}` }),
  id,
  embedding: null,
  embeddingModel: null,
});

const brief = (overrides: Record<string, unknown> = {}) => ({
  hook: "Stop planning and start shipping",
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

class RoutedLlm implements LlmClient {
  readonly prompts: string[] = [];
  constructor(private readonly respond: (platform: Platform) => unknown) {}
  generateObject<T>(options: GenerateObjectOptions<T>): Promise<T> {
    this.prompts.push(options.prompt);
    const platform = PLATFORMS.find((p) => options.prompt.includes(`Target platform: ${p}.`));
    if (!platform) return Promise.reject(new Error("prompt did not name a platform"));
    try {
      return Promise.resolve(options.schema.parse(this.respond(platform)));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

const rankerFor = (byPlatform: Partial<Record<Platform, StoredPost[]>>): Ranker & { asked: Platform[] } => ({
  asked: [],
  execute(platforms) {
    const platform = platforms?.[0];
    if (platform) this.asked.push(platform);
    return Promise.resolve((platform ? (byPlatform[platform] ?? []) : []).map((post): Candidate => ({ post, score: 1 })));
  },
});

const arms = (...rows: [Platform, string, number, number][]): ArmStats[] =>
  rows.map(([platform, format, pulls, totalReward]) => ({ arm: { platform, format }, pulls, totalReward }));

const build = (opts: {
  healthy: Platform[];
  candidates: Partial<Record<Platform, StoredPost[]>>;
  llm?: LlmClient;
  stats?: ArmStats[];
  tasks?: InMemoryTasks;
  niche?: InMemoryNiche;
  samples?: SampleMaker;
}) => {
  const tasks = opts.tasks ?? new InMemoryTasks(opts.stats ?? []);
  const ranker = rankerFor(opts.candidates);
  const llm: RoutedLlm | LlmClient = opts.llm ?? new RoutedLlm(() => brief());
  return {
    tasks,
    ranker,
    llm,
    useCase: new BuildDailyTask({
      tasks,
      runs: new InMemoryRuns(opts.healthy),
      niche: opts.niche ?? new InMemoryNiche(niche),
      playbooks: new InMemoryPlaybooks({ id: "pb-1", content: "Contrarian hooks win." }),
      ranker,
      enricher: new FakeEnricher({ fullText: "Shipping fast beats planning forever", topComments: [], transcript: null }),
      llm,
      rng: createRng(1),
      clock,
      explorationFloor: 0,
      ...(opts.samples ? { samples: opts.samples } : {}),
    }),
  };
};

describe("BuildDailyTask", () => {
  it("builds one task per platform that has fresh posts, each with its own source and format", async () => {
    const { useCase, tasks } = build({
      healthy: ["linkedin", "x", "tiktok"],
      candidates: { linkedin: [source("l1", "linkedin")], x: [source("x1", "x")], tiktok: [source("t1", "tiktok")] },
    });

    const result = await useCase.execute();

    expect(result.tasks.map((t) => t.platform).sort()).toEqual(["linkedin", "tiktok", "x"]);
    expect(tasks.tasks).toHaveLength(3);
    for (const task of result.tasks) {
      expect(task).toMatchObject({ date: "2026-11-27", status: "pending", playbookId: "pb-1" });
      expect(task.sourcePostId).toBe({ linkedin: "l1", x: "x1", tiktok: "t1" }[task.platform as "linkedin" | "x" | "tiktok"]);
    }
    expect(result.skipped.map((s) => s.platform).sort()).toEqual(["instagram", "reddit", "threads", "youtube"]);
  });

  it("says why a platform was skipped", async () => {
    const { useCase } = build({ healthy: ["linkedin", "x"], candidates: { linkedin: [source("l1", "linkedin")], x: [] } });
    const result = await useCase.execute();
    const reason = (p: Platform) => result.skipped.find((s) => s.platform === p)?.reason ?? "";
    expect(reason("reddit")).toContain("no fresh posts");
    expect(reason("x")).toContain("no unused");
  });

  it("is idempotent: a second run builds nothing new and calls no models", async () => {
    const { useCase, tasks, llm } = build({ healthy: ["linkedin"], candidates: { linkedin: [source("l1", "linkedin")] } });
    const first = await useCase.execute();
    if (!(llm instanceof RoutedLlm)) throw new Error("expected the routed llm");
    const promptsAfterFirst = llm.prompts.length;
    const second = await useCase.execute();
    expect(second.tasks.map((t) => t.id)).toEqual(first.tasks.map((t) => t.id));
    expect(tasks.tasks).toHaveLength(1);
    expect(llm.prompts).toHaveLength(promptsAfterFirst);
  });

  it("fills in only the missing platforms on a later run", async () => {
    const first = build({ healthy: ["linkedin"], candidates: { linkedin: [source("l1", "linkedin")], x: [source("x1", "x")] } });
    await first.useCase.execute();
    const { useCase, tasks } = build({
      healthy: ["linkedin", "x"],
      candidates: { linkedin: [source("l2", "linkedin")], x: [source("x1", "x")] },
      tasks: first.tasks,
    });
    const result = await useCase.execute();
    expect(tasks.tasks.map((t) => t.platform).sort()).toEqual(["linkedin", "x"]);
    expect(result.tasks).toHaveLength(2);
  });

  it("can be limited to some platforms", async () => {
    const { useCase, ranker } = build({
      healthy: ["linkedin", "x"],
      candidates: { linkedin: [source("l1", "linkedin")], x: [source("x1", "x")] },
    });
    const result = await useCase.execute({ platforms: ["x"] });
    expect(result.tasks.map((t) => t.platform)).toEqual(["x"]);
    expect(ranker.asked).toEqual(["x"]);
  });

  it("one platform failing does not stop the others", async () => {
    const copied = "Shipping fast beats planning forever and everyone knows it is true today for sure";
    const llm = new RoutedLlm((platform) => (platform === "x" ? brief({ hook: copied }) : brief()));
    const { useCase } = build({
      healthy: ["linkedin", "x"],
      llm,
      candidates: { linkedin: [source("l1", "linkedin")], x: [source("x1", "x", copied)] },
    });
    const result = await useCase.execute();
    expect(result.tasks.map((t) => t.platform)).toEqual(["linkedin"]);
    expect(result.skipped.find((s) => s.platform === "x")?.reason).toContain("repeats");
  });

  it("picks the format from the bandit statistics of that platform only", async () => {
    const { useCase } = build({
      healthy: ["linkedin", "instagram"],
      candidates: { linkedin: [source("l1", "linkedin")], instagram: [source("i1", "instagram")] },
      stats: arms(
        ["linkedin", "text_post", 20, 18],
        ["linkedin", "carousel", 20, 3],
        ["linkedin", "image_post", 20, 3],
        ["instagram", "short_video", 20, 3],
        ["instagram", "carousel", 20, 3],
        ["instagram", "image_post", 20, 19],
      ),
    });
    const byPlatform = new Map((await useCase.execute()).tasks.map((t) => [t.platform, t.format]));
    expect(byPlatform.get("linkedin")).toBe("text_post");
    expect(byPlatform.get("instagram")).toBe("image_post");
  });

  it("skips sources that were already used", async () => {
    const tasks = new InMemoryTasks([], ["l1"]);
    const { useCase } = build({ healthy: ["linkedin"], tasks, candidates: { linkedin: [source("l1", "linkedin"), source("l2", "linkedin")] } });
    expect((await useCase.execute()).tasks[0]?.sourcePostId).toBe("l2");
  });

  it("requires an approved niche", async () => {
    const { useCase } = build({ healthy: ["linkedin"], candidates: {}, niche: new InMemoryNiche(null) });
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoApprovedNicheError);
  });

  it("still builds when enrichment fails", async () => {
    const tasks = new InMemoryTasks();
    const useCase = new BuildDailyTask({
      tasks,
      runs: new InMemoryRuns(["linkedin"]),
      niche: new InMemoryNiche(niche),
      playbooks: new InMemoryPlaybooks(null),
      ranker: rankerFor({ linkedin: [source("l1", "linkedin")] }),
      enricher: new FakeEnricher(new Error("page blocked")),
      llm: new RoutedLlm(() => brief()),
      rng: createRng(1),
      clock,
      explorationFloor: 0,
    });
    const result = await useCase.execute();
    expect(result.tasks[0]?.playbookId).toBeNull();
  });
});

describe("sample posts", () => {
  const samples = (platform: Platform) => ({ execute: () => Promise.resolve({ samples: [{ angle: "a", text: `post for ${platform}` }], passed: true }) });

  it("attaches samples to text-platform tasks only", async () => {
    const { useCase } = build({ healthy: ["x", "tiktok"], candidates: { x: [source("x1", "x")], tiktok: [source("t1", "tiktok")] }, samples: samples("x") });
    const result = await useCase.execute();
    expect(result.tasks.find((t) => t.platform === "x")?.brief.samples).toHaveLength(1);
    expect(result.tasks.find((t) => t.platform === "tiktok")?.brief.samples).toBeUndefined();
  });

  it("keeps the task when writing samples fails", async () => {
    const { useCase } = build({ healthy: ["x"], candidates: { x: [source("x1", "x")] }, samples: { execute: () => Promise.reject(new Error("model down")) } });
    const result = await useCase.execute();
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0]?.brief.samples).toBeUndefined();
  });
});

describe("types", () => {
  it("exposes the error class used for copied briefs", () => {
    expect(new BriefTooCloseError(14).message).toContain("14");
    expect(z.string().parse("ok")).toBe("ok");
  });
});
