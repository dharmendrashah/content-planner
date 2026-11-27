import { describe, expect, it } from "vitest";
import type { StoredBrief } from "@planner/domain";
import { GenerateSamples } from "./generate-samples";
import { TaskNotFoundError } from "./errors";
import { WriteSamples } from "./write-samples";
import { InMemoryAnalyses, InMemoryNiche, InMemoryPosts, InMemoryTasks, ScriptedLlm, makePost, niche } from "./testing/fakes";

const brief: StoredBrief = {
  hook: "Warm domains first",
  structure: [{ beat: "a", note: "n" }, { beat: "b", note: "n" }, { beat: "c", note: "n" }],
  whatToChange: ["Use your limits"], caption: "c", suggestedPostTime: "t", metricToWatch: "m",
  inspiration: { url: "https://x.com/a/status/1", authorHandle: "a" },
};

const samples = [
  { angle: "contrarian", text: "Spam filters read your copy now. Cap each inbox at 25 sends and vary the first line, or the domain burns early." },
  { angle: "checklist", text: "Before launch: SPF, DKIM and DMARC aligned, a secondary domain warmed for two weeks, and a bounce check on every list." },
  { angle: "mistake", text: "The mistake I see most in outbound setups: one domain, one inbox, three hundred sends a day. Spread the volume instead." },
  { angle: "question", text: "What is the first thing you check when reply rates fall off a cliff: the list, the copy, or the inbox placement?" },
  { angle: "how-to", text: "Quick deliverability audit: send ten emails to seed accounts, note which land in spam, and change one variable at a time." },
];

const setup = async (platform: "x" | "instagram", format: "text_post" | "image_post") => {
  const posts = new InMemoryPosts();
  const src = await posts.upsert(makePost({ platform, externalId: "s", text: "Totally different source text about sourdough starters." }), null);
  const tasks = new InMemoryTasks();
  const task = await tasks.insert({ date: "2026-11-28", platform, format, sourcePostId: src.id, brief, playbookId: null });
  return { posts, tasks, task };
};

const make = (ctx: Awaited<ReturnType<typeof setup>>, llm: ScriptedLlm) =>
  new GenerateSamples({ tasks: ctx.tasks, posts: ctx.posts, analyses: new InMemoryAnalyses(), niche: new InMemoryNiche(niche), writer: new WriteSamples({ llm }) });

describe("GenerateSamples", () => {
  it("writes samples for a text-platform task and saves them with its brief", async () => {
    const ctx = await setup("x", "text_post");
    const result = await make(ctx, new ScriptedLlm([{ samples }])).execute({ taskId: ctx.task.id });
    expect(result.samples).toHaveLength(5);
    expect((await ctx.tasks.findById(ctx.task.id))?.brief.samples).toHaveLength(5);
    expect((await ctx.tasks.findById(ctx.task.id))?.brief.hook).toBe("Warm domains first");
  });

  it("does nothing, and calls no model, for platforms where the post is not plain text", async () => {
    const ctx = await setup("instagram", "image_post");
    const llm = new ScriptedLlm([]);
    const result = await make(ctx, llm).execute({ taskId: ctx.task.id });
    expect(result.samples).toEqual([]);
    expect(llm.prompts).toHaveLength(0);
  });

  it("does not save anything when no sample passes the rules", async () => {
    const ctx = await setup("x", "text_post");
    const bad = { angle: "bad", text: "We ran 12 campaigns last month and booked 80 calls from them." };
    const result = await make(ctx, new ScriptedLlm([{ samples: [bad] }, { samples: [bad] }, { samples: [bad] }])).execute({ taskId: ctx.task.id });
    expect(result.samples).toEqual([]);
    expect((await ctx.tasks.findById(ctx.task.id))?.brief.samples).toBeUndefined();
  });

  it("rejects an unknown task", async () => {
    const ctx = await setup("x", "text_post");
    await expect(make(ctx, new ScriptedLlm([])).execute({ taskId: "nope" })).rejects.toBeInstanceOf(TaskNotFoundError);
  });
});
