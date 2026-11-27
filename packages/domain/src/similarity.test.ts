import { describe, expect, it } from "vitest";
import { cosine, dedupeBySimilarity, isTooSimilar } from "./index";

describe("cosine", () => {
  it("is 1 for identical direction and 0 for orthogonal", () => {
    expect(cosine([1, 0], [2, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
  });
  it("is 0 for a zero vector", () => {
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });
  it("throws on length mismatch", () => {
    expect(() => cosine([1], [1, 2])).toThrow();
  });
});

describe("dedupeBySimilarity", () => {
  it("keeps the first of near-duplicates, preserving order", () => {
    const items = [
      { id: "a", v: [1, 0] },
      { id: "b", v: [0.99, 0.01] },
      { id: "c", v: [0, 1] },
    ];
    const kept = dedupeBySimilarity(items, (i) => i.v, 0.95);
    expect(kept.map((i) => i.id)).toEqual(["a", "c"]);
  });
});

describe("isTooSimilar", () => {
  it("flags a vector close to any reference", () => {
    expect(isTooSimilar([1, 0], [[0, 1], [0.99, 0.01]], 0.95)).toBe(true);
    expect(isTooSimilar([1, 0], [[0, 1]], 0.95)).toBe(false);
  });
});
