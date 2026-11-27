import { describe, expect, it } from "vitest";
import { checkSamples, SAMPLE_SPECS } from "./judges/rules";
import { type SampleReviewer, WriteSamples } from "./write-samples";
import { ScriptedLlm, makePost, niche } from "./testing/fakes";
import type { StoredPost } from "./ports";
import type { StoredBrief } from "@planner/domain";

const brief: StoredBrief = {
  hook: "Warm domains before you send",
  structure: [{ beat: "Claim", note: "n" }, { beat: "Steps", note: "n" }, { beat: "Ask", note: "n" }],
  whatToChange: ["Use your own limits"],
  caption: "cap",
  suggestedPostTime: "t",
  metricToWatch: "replies",
  inspiration: { url: "https://x.com/a/status/1", authorHandle: "a" },
};

const source = (platform: "x" | "reddit" | "threads" | "linkedin" = "x", text = "Cold email in 2026 looks nothing like 2024 because spam filters now read the copy itself."): StoredPost => ({
  ...makePost({ platform, text, authorHandle: "creator" }),
  id: "s1",
  embedding: null,
  embeddingModel: null,
});

const xSamples = [
  { angle: "contrarian", text: "Spam filters read your copy now. Cap each inbox at 25 sends and vary the first line, or the domain burns before the sequence finishes." },
  { angle: "checklist", text: "Before launch: SPF, DKIM and DMARC aligned, a secondary domain warmed for two weeks, and a bounce check on every list you load." },
  { angle: "mistake", text: "The mistake I see most in outbound setups: one domain, one inbox, three hundred sends a day. Spread the volume instead." },
  { angle: "question", text: "What is the first thing you check when reply rates fall off a cliff: the list, the copy, or the inbox placement?" },
  { angle: "how-to", text: "Quick deliverability audit: send ten emails to seed accounts, note which land in spam, and change one variable at a time." },
];

describe("checkSamples", () => {
  const check = (samples: { angle: string; text: string }[], platform: "x" | "reddit" | "threads" | "linkedin" = "x", sourceText = "Totally different original text about sourdough.") =>
    checkSamples({ platform, samples, sourceText, maxSharedWords: 8 });

  it("accepts a clean set", () => {
    const r = check(xSamples);
    expect(r.clean).toHaveLength(5);
    expect(r.report.pass).toBe(true);
  });

  it("rejects over-long posts, em dashes, bait, links and too many hashtags, naming the sample", () => {
    const bad = [
      { angle: "long", text: "x".repeat(300) },
      { angle: "dash", text: "Warm your domain first \u2014 then send the sequence to a clean list." },
      { angle: "bait", text: "Comment SEND below and I will DM you the sequence that books meetings." },
      { angle: "link", text: "Full guide to inbox warmup is here https://example.com/guide for you." },
      { angle: "tags", text: "Warm domains before you send anything at all #coldemail #outbound #gtm #sales" },
    ];
    const r = check([...bad, ...xSamples.slice(0, 1)]);
    expect(r.clean.map((s) => s.angle)).toEqual(["contrarian"]);
    const problems = r.report.problems.join("\n");
    expect(problems).toContain("sample 1");
    expect(problems).toMatch(/280/);
    expect(problems).toContain("em dash");
    expect(problems).toContain("engagement bait");
    expect(problems).toContain("link");
    expect(problems).toContain("hashtags");
  });

  it("rejects an invented first-person result but allows a placeholder and plain advice", () => {
    const r = check([
      { angle: "claim", text: "We booked 40 calls from 900 emails last quarter using this exact sequence." },
      { angle: "placeholder", text: "We booked [your figure] calls from one sequence, and the reason was the list." },
      { angle: "advice", text: "Cap each inbox at 30 sends a day and warm new domains for two weeks first." },
    ]);
    expect(r.clean.map((s) => s.angle)).toEqual(["placeholder", "advice"]);
    expect(r.report.problems.join()).toContain("invented");
  });

  it("rejects an unsourced statistic but allows a threshold", () => {
    const r = check([
      { angle: "stat", text: "Specific context gets 40% higher reply rates, so name the pain point in line one." },
      { angle: "limit", text: "Keep bounce rate under 2% and cap each inbox at 30 sends a day before you scale." },
    ]);
    expect(r.clean.map((s) => s.angle)).toEqual(["limit"]);
    expect(r.report.problems.join()).toContain("statistic");
  });

  it("rejects figures borrowed from the original and sets that end on too many questions", () => {
    const borrowed = checkSamples({ platform: "x", sourceText: "Booking 10 calls took 3,400 touches.", maxSharedWords: 8, samples: [{ angle: "b", text: "You need about 3400 touches to book a handful of calls, so plan the list size first." }] });
    expect(borrowed.clean).toHaveLength(0);
    expect(borrowed.report.problems.join()).toContain("figures");
    const qs = [
      "Which do you audit first when replies stop: the list, the copy or the inbox placement?",
      "How long does your team warm a fresh secondary domain before it carries real volume?",
      "Where do your bounce checks sit in the sequence build, before upload or after?",
    ].map((text, i) => ({ angle: `q${i}`, text }));
    const r = check(qs);
    expect(r.clean).toHaveLength(2);
    expect(r.report.problems.join()).toContain("question");
  });

  it("rejects more than one placeholder in a post", () => {
    const r = check([{ angle: "many", text: "We got [your figure] replies from [your figure] emails in [your figure] days with this." }]);
    expect(r.clean).toHaveLength(0);
    expect(r.report.problems.join()).toContain("placeholder");
  });

  it("rejects copied wording and drops a later sample that repeats an earlier one", () => {
    const source = "Cold email in 2026 looks nothing like it did in 2024 because spam filters now read the copy itself.";
    const copied = check([{ angle: "copy", text: "Cold email in 2026 looks nothing like it did in 2024, so change your approach this quarter." }], "x", source);
    expect(copied.clean).toHaveLength(0);
    expect(copied.report.problems.join()).toContain("copies");
    const same = "Cap each inbox at thirty sends a day and rotate secondary domains weekly to protect reputation.";
    const r = check([{ angle: "one", text: same }, { angle: "two", text: `${same} Then measure placement.` }]);
    expect(r.clean.map((s) => s.angle)).toEqual(["one"]);
    expect(r.report.problems.join()).toContain("repeats");
  });

  it("requires distinct angles", () => {
    const r = check([{ angle: "Checklist", text: xSamples[0]?.text ?? "" }, { angle: "checklist", text: xSamples[1]?.text ?? "" }]);
    expect(r.clean).toHaveLength(1);
    expect(r.report.problems.join()).toContain("angle");
  });

  it("applies each platform's limits and shape", () => {
    expect(SAMPLE_SPECS.x.max).toBe(280);
    expect(SAMPLE_SPECS.threads.max).toBe(500);
    const tooShort = check([{ angle: "short", text: "Warm domains." }]);
    expect(tooShort.clean).toHaveLength(0);
    const reddit = check([{ angle: "ok", text: `Why do my cold emails land in spam after week three?\n\n${"We cut volume per inbox and added a second domain, and placement improved over the next few sends. ".repeat(3)}What would you check first when this happens?` }], "reddit");
    expect(reddit.clean).toHaveLength(1);
    const redditNoBody = check([{ angle: "title only", text: "Why do my cold emails land in spam after week three of a campaign for real?" }], "reddit");
    expect(redditNoBody.clean).toHaveLength(0);
    const longTitle = check([{ angle: "long title", text: `${"t".repeat(320)}\n\n${"body text goes here. ".repeat(20)}` }], "reddit");
    expect(longTitle.report.problems.join()).toContain("title");
  });
});

const reviewer = (results: { pass: boolean; score: number; feedback: string[] }[]): SampleReviewer & { calls: number } => ({
  calls: 0,
  review() {
    this.calls++;
    const next = results.shift();
    if (!next) throw new Error("no review scripted");
    return Promise.resolve(next);
  },
});

const input = (platform: "x" | "reddit" | "threads" | "linkedin" = "x") => ({ niche, source: source(platform), brief, platform, analysis: null });

describe("WriteSamples", () => {
  it("returns five clean samples when the first attempt is good, and tells the model the platform rules and the source", async () => {
    const llm = new ScriptedLlm([{ samples: xSamples }]);
    const result = await new WriteSamples({ llm }).execute(input());
    expect(result.samples).toHaveLength(5);
    expect(result.passed).toBe(true);
    expect(llm.prompts[0]).toContain("280 characters");
    expect(llm.prompts[0]).toContain("spam filters now read the copy itself");
    expect(llm.prompts[0]).toContain("5");
  });

  it("never returns a sample that fails the rules, and asks for replacements", async () => {
    const llm = new ScriptedLlm([
      { samples: [...xSamples.slice(0, 3), { angle: "bad1", text: "We ran 12 campaigns last month and booked 80 calls from them." }, { angle: "bad2", text: "Comment SEND and I will DM you the template for free right now." }] },
      { samples: [{ angle: "fix1", text: "Check placement before copy: seed ten inboxes, read where each lands, then change one variable at a time." }, { angle: "fix2", text: "A warmed secondary domain does more for reply rate than a rewritten subject line ever will." }] },
    ]);
    const result = await new WriteSamples({ llm }).execute(input());
    expect(result.samples.map((s) => s.angle)).toEqual(["contrarian", "checklist", "mistake", "fix1", "fix2"]);
    expect(result.passed).toBe(true);
    expect(llm.prompts[1]).toContain("invented");
    expect(llm.prompts[1]).toContain("engagement bait");
  });

  it("after the attempts run out it returns the clean ones it has and marks the set as not passed", async () => {
    const bad = { angle: "bad", text: "We ran 12 campaigns last month and booked 80 calls from them." };
    const llm = new ScriptedLlm([{ samples: [...xSamples.slice(0, 2), bad] }, { samples: [bad] }, { samples: [bad] }]);
    const result = await new WriteSamples({ llm, maxAttempts: 3 }).execute(input());
    expect(result.samples.map((s) => s.angle)).toEqual(["contrarian", "checklist"]);
    expect(result.passed).toBe(false);
  });

  it("uses the reviewer's feedback and retries when it fails a clean set", async () => {
    const llm = new ScriptedLlm([{ samples: xSamples }, { samples: xSamples.map((s) => ({ ...s, angle: `${s.angle} v2` })) }]);
    const r = reviewer([{ pass: false, score: 5, feedback: ["Hooks are too similar"] }, { pass: true, score: 8, feedback: [] }]);
    const result = await new WriteSamples({ llm, reviewer: r }).execute(input());
    expect(r.calls).toBe(2);
    expect(llm.prompts[1]).toContain("Hooks are too similar");
    expect(result.passed).toBe(true);
  });

  it("keeps the best reviewed set when the reviewer never passes", async () => {
    const llm = new ScriptedLlm([{ samples: xSamples }, { samples: xSamples.map((s) => ({ ...s, angle: `${s.angle} v2` })) }]);
    const r = reviewer([{ pass: false, score: 4, feedback: ["weak"] }, { pass: false, score: 6.5, feedback: ["better"] }]);
    const result = await new WriteSamples({ llm, reviewer: r, maxAttempts: 2 }).execute(input());
    expect(result.passed).toBe(false);
    expect(result.samples[0]?.angle).toBe("contrarian v2");
  });

  it("asks Reddit for four posts that each start with a title", async () => {
    const llm = new ScriptedLlm([{ samples: [] }]);
    await new WriteSamples({ llm, maxAttempts: 1 }).execute(input("reddit"));
    expect(llm.prompts[0]).toContain("4");
    expect(llm.prompts[0]).toMatch(/title/i);
  });
});
