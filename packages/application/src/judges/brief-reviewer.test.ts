import { describe, expect, it } from "vitest";
import type { Brief } from "@planner/domain";
import { JudgedBriefReviewer } from "./brief-reviewer";
import { LlmJudge } from "./llm-judge";
import { ScriptedLlm, makePost, niche } from "../testing/fakes";
import type { StoredPost } from "../ports";

const source: StoredPost = { ...makePost(), id: "s", embedding: null, embeddingModel: null };
const brief: Brief = { hook: "h", structure: [{ beat: "b", note: "n" }], whatToChange: ["c"], caption: "cap", suggestedPostTime: "t", metricToWatch: "m", inspiration: { url: "https://example.com", authorHandle: "a" } };
const input = { brief, source, format: "text_post" as const, ruleProblems: [] };

describe("JudgedBriefReviewer", () => {
  it("turns a failing verdict into feedback made of its problems and fixes", async () => {
    const llm = new ScriptedLlm([{ score: 5, strengths: [], problems: ["weak hook"], fixes: ["add a number"], fabricatedClaims: false }]);
    const review = await new JudgedBriefReviewer(new LlmJudge(llm), () => Promise.resolve(niche)).review(input);
    expect(review).toEqual({ pass: false, score: 5, feedback: ["weak hook", "add a number"] });
  });
  it("fails a brief with fabricated claims even when the score is high", async () => {
    const llm = new ScriptedLlm([{ score: 9, strengths: [], problems: ["invented 25 setups"], fixes: [], fabricatedClaims: true }]);
    expect((await new JudgedBriefReviewer(new LlmJudge(llm), () => Promise.resolve(niche)).review(input)).pass).toBe(false);
  });
  it("does not block when there is no approved niche to judge against", async () => {
    const review = await new JudgedBriefReviewer(new LlmJudge(new ScriptedLlm([])), () => Promise.resolve(null)).review(input);
    expect(review.pass).toBe(true);
  });
});
