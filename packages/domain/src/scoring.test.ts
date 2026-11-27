import { describe, expect, it } from "vitest";
import type { Post } from "./index";
import {
  percentiles,
  tractionRatio,
  looksLikeCommentBait,
  ageAdjusted,
  engagementScore,
  median,
  outlierRatio,
  rankStage1,
  zScores,
} from "./index";

const now = new Date("2026-11-27T12:00:00Z");

const post = (overrides: Partial<Post> & { id: string }): Post & { id: string } => ({
  platform: "reddit",
  source: "collected",
  externalId: overrides.id,
  url: `https://example.com/${overrides.id}`,
  authorHandle: "a",
  text: overrides.id,
  mediaType: "text",
  postedAt: new Date("2026-11-26T12:00:00Z"),
  metrics: {},
  ...overrides,
});

describe("median", () => {
  it("handles odd, even and empty input", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("outlierRatio", () => {
  it("divides value by the author baseline", () => {
    expect(outlierRatio(500, 100)).toBe(5);
  });
  it("never divides by less than 1", () => {
    expect(outlierRatio(50, 0)).toBe(50);
  });
});

describe("engagementScore", () => {
  it("weights comments, shares and saves above likes", () => {
    const likesOnly = engagementScore({ likes: 10 });
    expect(engagementScore({ comments: 10 })).toBeGreaterThan(likesOnly);
    expect(engagementScore({ shares: 10 })).toBeGreaterThan(engagementScore({ comments: 10 }));
    expect(engagementScore({ saves: 10 })).toBeGreaterThan(likesOnly);
  });
  it("treats missing metrics as zero", () => {
    expect(engagementScore({})).toBe(0);
  });
});

describe("ageAdjusted", () => {
  it("lowers the score of older posts", () => {
    expect(ageAdjusted(100, 72)).toBeLessThan(ageAdjusted(100, 2));
  });
  it("does not inflate brand-new posts", () => {
    expect(ageAdjusted(100, 0)).toBe(100);
  });
});

describe("zScores", () => {
  it("standardises values", () => {
    const z = zScores([1, 2, 3]);
    expect(z[1]).toBeCloseTo(0);
    expect(z[0]).toBeLessThan(0);
    expect(z[2]).toBeGreaterThan(0);
  });
  it("returns zeros when there is no variance", () => {
    expect(zScores([5, 5, 5])).toEqual([0, 0, 0]);
  });
});

describe("traction and bait handling", () => {
  it("drops posts with negligible engagement instead of ranking them", () => {
    const tiny = post({ id: "tiny", metrics: { views: 120, likes: 2 } });
    const real = post({ id: "real", metrics: { likes: 80, comments: 10 } });
    expect(rankStage1([tiny, real], now, 5).map((r) => r.post.id)).toEqual(["real"]);
  });

  it("detects comment-gated bait by its comments-to-likes shape, except on discussion platforms", () => {
    const bait = post({ id: "b", platform: "instagram", metrics: { likes: 1231, comments: 2827 } });
    const organic = post({ id: "o", platform: "instagram", metrics: { likes: 1231, comments: 200 } });
    const thread = post({ id: "r", platform: "reddit", metrics: { likes: 100, comments: 400 } });
    const few = post({ id: "f", platform: "instagram", metrics: { likes: 5, comments: 30 } });
    expect(looksLikeCommentBait(bait)).toBe(true);
    expect(looksLikeCommentBait(organic)).toBe(false);
    expect(looksLikeCommentBait(thread)).toBe(false);
    expect(looksLikeCommentBait(few)).toBe(false);
  });

  it("ranks an organic post above a comment-bait post with similar weighted engagement", () => {
    const bait = post({ id: "bait", platform: "linkedin", authorFollowers: 2000, metrics: { likes: 95, comments: 300 } });
    const organic = post({ id: "organic", platform: "linkedin", authorFollowers: 2000, metrics: { likes: 380, comments: 90 } });
    const [first] = rankStage1([bait, organic], now, 2);
    expect(first?.post.id).toBe("organic");
  });
});

describe("rankStage1", () => {
  it("keeps the top N per platform, best first", () => {
    const posts = [
      post({ id: "low", metrics: { likes: 5 }, authorFollowers: 1000 }),
      post({ id: "high", metrics: { likes: 5000, comments: 400 }, authorFollowers: 1000 }),
      post({ id: "mid", metrics: { likes: 200 }, authorFollowers: 1000 }),
      post({ id: "x-high", platform: "x", metrics: { likes: 900 }, authorFollowers: 1000 }),
    ];
    const ranked = rankStage1(posts, now, 2);
    const reddit = ranked.filter((r) => r.post.platform === "reddit");
    expect(reddit.map((r) => r.post.id)).toEqual(["high", "mid"]);
    expect(ranked.filter((r) => r.post.platform === "x")).toHaveLength(1);
  });

  it("rewards posts that beat a small author's baseline", () => {
    const small = post({ id: "small", metrics: { likes: 400 }, authorFollowers: 500 });
    const big = post({ id: "big", metrics: { likes: 400 }, authorFollowers: 900_000 });
    const [first] = rankStage1([big, small], now, 2);
    expect(first?.post.id).toBe("small");
  });

  it("ranks an older post below an equally engaged fresh one", () => {
    const fresh = post({ id: "fresh", postedAt: new Date("2026-11-27T06:00:00Z"), metrics: { likes: 300 } });
    const old = post({ id: "old", postedAt: new Date("2026-11-20T06:00:00Z"), metrics: { likes: 300 } });
    const [first] = rankStage1([old, fresh], now, 2);
    expect(first?.post.id).toBe("fresh");
  });
});

describe("percentiles", () => {
  it("ranks values from 0 to 1, with ties sharing a rank", () => {
    expect(percentiles([10, 30, 20])).toEqual([0, 1, 0.5]);
    expect(percentiles([5, 5, 9])).toEqual([0.25, 0.25, 1]);
  });
  it("handles one value and none", () => {
    expect(percentiles([42])).toEqual([0.5]);
    expect(percentiles([])).toEqual([]);
  });
});

describe("tractionRatio", () => {
  it("is higher for the same engagement on a smaller account", () => {
    const small = post({ id: "s", authorFollowers: 300, metrics: { likes: 200 } });
    const big = post({ id: "b", authorFollowers: 300_000, metrics: { likes: 200 } });
    expect(tractionRatio(small, now)).toBeGreaterThan(tractionRatio(big, now));
  });
});
