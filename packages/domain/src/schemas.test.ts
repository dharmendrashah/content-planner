import { describe, expect, it } from "vitest";
import { NicheProfileSchema, PLATFORM_FORMATS, PLATFORMS, PostSchema } from "./index";

const validPost = {
  platform: "reddit",
  source: "collected",
  externalId: "abc123",
  url: "https://reddit.com/r/x/comments/abc123",
  authorHandle: "someone",
  text: "A post",
  mediaType: "text",
  postedAt: new Date("2026-11-20T10:00:00Z"),
  metrics: { likes: 10 },
} as const;

describe("PostSchema", () => {
  it("accepts a valid post", () => {
    expect(PostSchema.parse(validPost).externalId).toBe("abc123");
  });

  it("rejects negative metrics", () => {
    expect(() => PostSchema.parse({ ...validPost, metrics: { likes: -1 } })).toThrow();
  });

  it("rejects an unknown platform", () => {
    expect(() => PostSchema.parse({ ...validPost, platform: "myspace" })).toThrow();
  });

  it("rejects non-integer metrics", () => {
    expect(() => PostSchema.parse({ ...validPost, metrics: { views: 1.5 } })).toThrow();
  });
});

describe("NicheProfileSchema", () => {
  const base = {
    description: "AI tooling for solo founders",
    keywords: ["ai agents"],
    hashtags: [],
    subreddits: [],
    seedAccounts: [],
    audience: "solo founders",
    voiceNotes: "plain, direct",
  };

  it("requires at least one keyword", () => {
    expect(() => NicheProfileSchema.parse({ ...base, keywords: [] })).toThrow();
  });

  it("accepts a valid profile", () => {
    expect(NicheProfileSchema.parse(base).keywords).toEqual(["ai agents"]);
  });
});

describe("platform formats", () => {
  it("defines at least one format for every platform", () => {
    for (const platform of PLATFORMS) {
      expect(PLATFORM_FORMATS[platform].length).toBeGreaterThan(0);
    }
  });
});
