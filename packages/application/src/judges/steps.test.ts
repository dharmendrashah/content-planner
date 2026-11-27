import { describe, expect, it } from "vitest";
import type { Brief } from "@planner/domain";
import { LlmJudge } from "./llm-judge";
import { judgeBrief, judgeCollection, judgeNiche, judgeRanking } from "./steps";
import { ScriptedLlm, makePost, niche } from "../testing/fakes";
import type { StoredPost } from "../ports";

const post = (i: number): StoredPost => ({ ...makePost({ externalId: `p${i}`, authorHandle: `a${i}`, text: `Cold email tip number ${i}` }), id: `id${i}`, embedding: null, embeddingModel: null });
const verdict = { score: 8, strengths: ["s"], problems: [], fixes: [] };
const brief: Brief = {
  hook: "h", structure: [{ beat: "b", note: "n" }], whatToChange: ["c"], caption: "cap", suggestedPostTime: "t", metricToWatch: "m",
  inspiration: { url: "https://example.com", authorHandle: "a" },
};

const run = async (fn: (judge: LlmJudge) => Promise<unknown>) => {
  const llm = new ScriptedLlm([verdict]);
  await fn(new LlmJudge(llm));
  return llm.prompts[0] ?? "";
};

describe("step judges build the right material", () => {
  it("niche: includes the business and the expanded profile", async () => {
    const prompt = await run((j) => judgeNiche(j, "Coldbirds books calls for GTM experts", niche));
    expect(prompt).toContain("Coldbirds books calls");
    expect(prompt).toContain("solo founders");
    expect(prompt).toContain("niche profile");
  });
  it("collection: lists each sampled post with metrics", async () => {
    const prompt = await run((j) => judgeCollection(j, niche, "x", [post(1), post(2)]));
    expect(prompt).toContain("@a1");
    expect(prompt).toContain("Cold email tip number 2");
    expect(prompt).toContain('"likes":100');
  });
  it("ranking: keeps rank order", async () => {
    const prompt = await run((j) => judgeRanking(j, niche, "x", [{ post: post(1), score: 0.9 }, { post: post(2), score: 0.4 }]));
    expect(prompt.indexOf("#1")).toBeLessThan(prompt.indexOf("#2"));
  });
  it("brief: shows source, brief and the automatic findings", async () => {
    const prompt = await run((j) => judgeBrief(j, { niche, platform: "linkedin", format: "text_post", source: post(1), brief, ruleProblems: ["no AI tells: em dash"] }));
    expect(prompt).toContain("Source post that worked");
    expect(prompt).toContain('"caption": "cap"');
    expect(prompt).toContain("no AI tells: em dash");
  });
  it("brief: says when the automatic checks were clean", async () => {
    const prompt = await run((j) => judgeBrief(j, { niche, platform: "x", format: "text_post", source: post(1), brief, ruleProblems: [] }));
    expect(prompt).toContain("Automatic checks found no problems");
  });
});
