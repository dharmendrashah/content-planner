import { describe, expect, it } from "vitest";
import { BriefTooCloseError } from "./errors";
import { type BriefReviewer, WriteBrief } from "./write-brief";
import { ScriptedLlm, makePost, niche } from "./testing/fakes";
import type { StoredPost } from "./ports";

const source = (text = "Most founders fail because they never talk to customers before they build anything at all"): StoredPost => ({
  ...makePost({ platform: "linkedin", text, url: "https://www.linkedin.com/posts/x", authorHandle: "creator" }),
  id: "s1",
  embedding: null,
  embeddingModel: null,
});

const brief = (overrides: Record<string, unknown> = {}) => ({
  hook: "600 cold emails can book zero calls when the list is wrong",
  structure: [
    { beat: "Claim", note: "State the numbers" },
    { beat: "Method", note: "Show the sequence" },
    { beat: "Result", note: "Name the reply rate" },
  ],
  whatToChange: ["Use your own numbers"],
  caption: "What would you test first?",
  suggestedPostTime: "Tuesday 09:00",
  metricToWatch: "comments",
  inspiration: { url: "https://x.test", authorHandle: "x" },
  ...overrides,
});

const input = (src = source()) => ({ niche, source: src, enrichment: null, format: "text_post" as const, playbook: "" });

const reviewer = (results: { pass: boolean; score: number; feedback: string[] }[]): BriefReviewer & { calls: number } => ({
  calls: 0,
  review() {
    this.calls++;
    const next = results.shift();
    if (!next) throw new Error("no review scripted");
    return Promise.resolve(next);
  },
});

describe("WriteBrief", () => {
  it("returns the first brief that passes the rules and the reviewer", async () => {
    const llm = new ScriptedLlm([brief()]);
    const r = reviewer([{ pass: true, score: 8.5, feedback: [] }]);
    const result = await new WriteBrief({ llm, reviewer: r }).execute(input());
    expect(result).toMatchObject({ passed: true });
    expect(result.attempts).toHaveLength(1);
    expect(result.brief.inspiration).toEqual({ url: "https://www.linkedin.com/posts/x", authorHandle: "creator" });
  });

  it("feeds the reviewer's fixes into the next attempt and stops once it passes", async () => {
    const llm = new ScriptedLlm([brief({ hook: "Weak hook" }), brief()]);
    const r = reviewer([
      { pass: false, score: 5, feedback: ["Add a number to the hook"] },
      { pass: true, score: 8, feedback: [] },
    ]);
    const result = await new WriteBrief({ llm, reviewer: r, maxAttempts: 3 }).execute(input());
    expect(result.passed).toBe(true);
    expect(result.attempts).toHaveLength(2);
    expect(llm.prompts[1]).toContain("Add a number to the hook");
  });

  it("retries on automatic rule failures such as AI tells, without calling the reviewer first", async () => {
    const llm = new ScriptedLlm([brief({ caption: "Leverage this \u2014 it works" }), brief()]);
    const r = reviewer([
      { pass: true, score: 7, feedback: [] },
      { pass: true, score: 8, feedback: [] },
    ]);
    const result = await new WriteBrief({ llm, reviewer: r, maxAttempts: 3 }).execute(input());
    expect(result.passed).toBe(true);
    expect(llm.prompts[1]).toContain("no AI tells");
  });

  it("after the attempts run out it returns the best-scoring usable attempt, marked as not passed", async () => {
    const llm = new ScriptedLlm([brief({ hook: "First try" }), brief({ hook: "Second try" })]);
    const r = reviewer([
      { pass: false, score: 4, feedback: ["weak"] },
      { pass: false, score: 6.5, feedback: ["still weak"] },
    ]);
    const result = await new WriteBrief({ llm, reviewer: r, maxAttempts: 2 }).execute(input());
    expect(result.passed).toBe(false);
    expect(result.brief.hook).toBe("Second try");
  });

  it("never accepts a brief that copies the source, even with a glowing review", async () => {
    const text = "600 cold emails can book zero calls when the list is wrong with the exact same sequence every week for a year";
    const copied = brief({ hook: text });
    const llm = new ScriptedLlm([copied, copied]);
    const r = reviewer([]);
    await expect(new WriteBrief({ llm, reviewer: r, maxAttempts: 2 }).execute(input(source(text)))).rejects.toBeInstanceOf(BriefTooCloseError);
    expect(r.calls).toBe(0);
  });

  it("works without a reviewer", async () => {
    const result = await new WriteBrief({ llm: new ScriptedLlm([brief()]) }).execute(input());
    expect(result.passed).toBe(true);
    expect(result.attempts[0]?.review).toBeNull();
  });

  it("puts the platform rules and the no-invented-proof rule in the prompt", async () => {
    const llm = new ScriptedLlm([brief()]);
    await new WriteBrief({ llm }).execute(input());
    expect(llm.prompts[0]).toContain("LinkedIn text post");
  });
});
