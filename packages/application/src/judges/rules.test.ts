import { describe, expect, it } from "vitest";
import type { Brief } from "@planner/domain";
import { checkBrief, checkCollection, checkRanking } from "./rules";
import { rulesReport } from "./report";
import { makePost } from "../testing/fakes";
import type { StoredPost } from "../ports";

const stored = (i: number, overrides: Partial<StoredPost> = {}): StoredPost => ({
  ...makePost({ externalId: `p${i}`, authorHandle: `a${i}`, text: `A reasonably long post about cold email number ${i}`, metrics: { likes: 10 + i } }),
  id: `id${i}`,
  embedding: null,
  embeddingModel: null,
  ...overrides,
});

const now = new Date("2026-11-27T12:00:00Z");

describe("rulesReport", () => {
  it("scores by the share of passing checks", () => {
    const r = rulesReport("s", "x", [
      { name: "a", pass: true, detail: "" },
      { name: "b", pass: false, detail: "bad" },
    ]);
    expect(r).toMatchObject({ pass: false, score: 5, kind: "rules" });
    expect(r.problems).toEqual(["b: bad"]);
  });
});

describe("checkCollection", () => {
  const good = Array.from({ length: 12 }, (_, i) => stored(i));
  it("passes a healthy batch", () => {
    expect(checkCollection({ platform: "x", posts: good, invalidCount: 1, now, minPosts: 10 }).pass).toBe(true);
  });
  it("fails when there are too few posts, stale posts, or no metrics", () => {
    const few = checkCollection({ platform: "x", posts: good.slice(0, 3), invalidCount: 0, now, minPosts: 10 });
    expect(few.problems.join()).toContain("enough posts");
    const stale = good.map((p) => ({ ...p, postedAt: new Date("2026-01-01T00:00:00Z") }));
    expect(checkCollection({ platform: "x", posts: stale, invalidCount: 0, now, minPosts: 10 }).problems.join()).toContain("recent");
    const noMetrics = good.map((p) => ({ ...p, metrics: {} }));
    expect(checkCollection({ platform: "x", posts: noMetrics, invalidCount: 0, now, minPosts: 10 }).problems.join()).toContain("engagement");
  });
  it("fails when too many rows were rejected", () => {
    expect(checkCollection({ platform: "x", posts: good, invalidCount: 40, now, minPosts: 10 }).problems.join()).toContain("schema valid");
  });
  it("detects duplicate ids", () => {
    expect(checkCollection({ platform: "x", posts: [good[0] as StoredPost, good[0] as StoredPost], invalidCount: 0, now, minPosts: 1 }).problems.join()).toContain("duplicate");
  });
});

describe("checkRanking", () => {
  it("passes sorted, unique finalists and fails unsorted or repeated authors", () => {
    expect(checkRanking("x", [{ post: stored(1), score: 0.9 }, { post: stored(2), score: 0.5 }]).pass).toBe(true);
    expect(checkRanking("x", [{ post: stored(1), score: 0.2 }, { post: stored(2), score: 0.5 }]).pass).toBe(false);
    expect(checkRanking("x", [{ post: stored(1), score: 0.9 }, { post: stored(1), score: 0.5 }]).pass).toBe(false);
    expect(checkRanking("x", []).pass).toBe(false);
  });
});

describe("checkBrief", () => {
  const brief: Brief = {
    hook: "600 cold emails can book zero calls when the list is wrong",
    structure: [
      { beat: "Claim", note: "State the numbers" },
      { beat: "Method", note: "Show the sequence" },
      { beat: "Result", note: "Name the reply rate" },
    ],
    whatToChange: ["Use your own numbers"],
    caption: "What would you test first?",
    suggestedPostTime: "Tue 09:00",
    metricToWatch: "comments",
    inspiration: { url: "https://example.com", authorHandle: "a" },
  };
  const input = { brief, platform: "linkedin" as const, format: "text_post" as const, sourceTexts: ["Totally unrelated source text"], maxSharedWords: 12 };

  it("passes a clean brief", () => {
    expect(checkBrief(input).report.pass).toBe(true);
  });
  it("fails copied wording, slop, long hooks and oversized captions", () => {
    const copied = checkBrief({ ...input, sourceTexts: [`${brief.hook} ${brief.caption} State the numbers Show the sequence`] });
    expect(copied.report.problems.join()).toContain("original wording");
    const slop = checkBrief({ ...input, brief: { ...brief, caption: "Leverage this \u2014 it works" } });
    expect(slop.report.problems.join()).toContain("no AI tells");
    const longHook = checkBrief({ ...input, brief: { ...brief, hook: new Array(30).fill("word").join(" ") } });
    expect(longHook.report.problems.join()).toContain("short hook");
    const tweet = checkBrief({ ...input, platform: "x", brief: { ...brief, caption: "x".repeat(300) } });
    expect(tweet.report.problems.join()).toContain("caption fits");
  });
  it("fails a brief that states results as the creator's own, but not placeholders or advice", () => {
    const invented = checkBrief({ ...input, brief: { ...brief, hook: "We ran $40k a month in pipeline for a year" } });
    expect(invented.report.problems.join()).toContain("no invented results");
    const placeholder = checkBrief({ ...input, brief: { ...brief, hook: "We booked [your number] calls from [your number] emails" } });
    expect(placeholder.report.pass).toBe(true);
    const advice = checkBrief({ ...input, brief: { ...brief, hook: "Cap every inbox at 25 sends a day" } });
    expect(advice.report.pass).toBe(true);
  });

  it("requires a script and shots for video", () => {
    expect(checkBrief({ ...input, platform: "tiktok", format: "short_video" }).report.problems.join()).toContain("video has script");
    const ok = checkBrief({ ...input, platform: "tiktok", format: "short_video", brief: { ...brief, script: "Say it.", shotList: ["face", "screen"] } });
    expect(ok.report.pass).toBe(true);
  });
});
