import { describe, expect, it } from "vitest";
import { BriefSchema, canTransition, longestSharedWordRun } from "./index";

describe("canTransition", () => {
  it("allows the happy path", () => {
    expect(canTransition("pending", "posted")).toBe(true);
    expect(canTransition("posted", "measured")).toBe(true);
    expect(canTransition("measured", "learned")).toBe(true);
  });
  it("allows skipping and expiring a pending task", () => {
    expect(canTransition("pending", "skipped")).toBe(true);
    expect(canTransition("pending", "expired")).toBe(true);
  });
  it("blocks going backwards or out of terminal states", () => {
    expect(canTransition("posted", "pending")).toBe(false);
    expect(canTransition("learned", "posted")).toBe(false);
    expect(canTransition("skipped", "posted")).toBe(false);
  });
});

describe("longestSharedWordRun", () => {
  it("finds the longest run of identical words, ignoring case and punctuation", () => {
    const a = "Most founders fail because they never talk to users before building.";
    const b = "I think founders fail because they NEVER talk to users, honestly.";
    expect(longestSharedWordRun(a, b)).toBe(8);
  });
  it("is 0 when nothing is shared", () => {
    expect(longestSharedWordRun("alpha beta", "gamma delta")).toBe(0);
  });
});

describe("BriefSchema", () => {
  const brief = {
    hook: "I deleted my roadmap.",
    structure: [{ beat: "Hook", note: "State the bold claim" }],
    whatToChange: ["Use your own numbers"],
    caption: "Roadmaps lie.",
    suggestedPostTime: "Tuesday 9:00",
    metricToWatch: "saves",
    inspiration: { url: "https://example.com/p", authorHandle: "someone" },
  };
  it("accepts a valid brief with optional video fields omitted", () => {
    expect(BriefSchema.parse(brief).hook).toBe("I deleted my roadmap.");
  });
  it("requires at least one structure beat", () => {
    expect(() => BriefSchema.parse({ ...brief, structure: [] })).toThrow();
  });
});
