import { describe, expect, it } from "vitest";
import {
  DEFAULT_BASELINE,
  HORIZONS,
  HORIZON_HOURS,
  aggregateOutcomes,
  baselineOf,
  liftOf,
  urlBelongsToPlatform,
  type OutcomeRow,
} from "./index";

describe("liftOf", () => {
  it("is 0 at baseline, positive above, negative below", () => {
    expect(liftOf(100, 100)).toBe(0);
    expect(liftOf(300, 100)).toBeGreaterThan(0);
    expect(liftOf(10, 100)).toBeLessThan(0);
  });
  it("stays finite when value or baseline is zero", () => {
    expect(Number.isFinite(liftOf(0, 0))).toBe(true);
  });
});

describe("baselineOf", () => {
  it("uses the median of past own results", () => {
    expect(baselineOf([10, 50, 30])).toBe(30);
  });
  it("falls back to a default when there is no history", () => {
    expect(baselineOf([])).toBe(DEFAULT_BASELINE);
  });
});

describe("horizons", () => {
  it("are ordered and have hour values", () => {
    const hours = HORIZONS.map((h) => HORIZON_HOURS[h]);
    expect(hours).toEqual([...hours].sort((a, b) => a - b));
  });
});

describe("urlBelongsToPlatform", () => {
  it("accepts the platform's hosts only", () => {
    expect(urlBelongsToPlatform("reddit", "https://www.reddit.com/r/x/comments/1/t/")).toBe(true);
    expect(urlBelongsToPlatform("x", "https://twitter.com/a/status/1")).toBe(true);
    expect(urlBelongsToPlatform("x", "https://reddit.com/x")).toBe(false);
    expect(urlBelongsToPlatform("tiktok", "https://evil.com/tiktok.com")).toBe(false);
    expect(urlBelongsToPlatform("linkedin", "javascript:alert(1)")).toBe(false);
    expect(urlBelongsToPlatform("linkedin", "nonsense")).toBe(false);
  });
});

describe("aggregateOutcomes", () => {
  const row = (taskId: string, hookType: string, lift: number): OutcomeRow => ({
    taskId,
    platform: "linkedin",
    format: "text_post",
    hookType,
    topic: "t",
    lift,
  });
  it("groups by platform, format and hook and sorts by mean lift", () => {
    const groups = aggregateOutcomes([row("a", "contrarian", 1), row("b", "contrarian", 3), row("c", "listicle", -1)]);
    expect(groups.map((g) => g.hookType)).toEqual(["contrarian", "listicle"]);
    expect(groups[0]).toMatchObject({ count: 2, meanLift: 2, taskIds: ["a", "b"] });
  });
});
