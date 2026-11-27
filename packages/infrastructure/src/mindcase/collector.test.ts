import { describe, expect, it } from "vitest";
import { PLATFORMS, PostSchema, type NicheProfile, type Platform } from "@planner/domain";
import { MindcaseClient, MindcaseError } from "./client";
import { MindcaseCollector, dropEmptyAndRepeats } from "./collector";
import { PLATFORM_SPECS } from "./platforms";
import { MindcasePostReader } from "./reader";
import linkedin from "./fixtures/linkedin-posts.json";
import twitter from "./fixtures/twitter-tweets.json";
import reddit from "./fixtures/reddit-posts.json";
import instagram from "./fixtures/instagram-posts.json";
import tiktok from "./fixtures/tiktok-posts.json";
import youtube from "./fixtures/youtube-videos.json";
import threads from "./fixtures/threads-posts.json";

const FIXTURES: Record<Platform, unknown[]> = { linkedin, x: twitter, reddit, instagram, tiktok, youtube, threads };
const niche: NicheProfile = {
  description: "Cold outreach for GTM experts",
  keywords: ["cold email", "linkedin outreach", "outbound sales"],
  hashtags: ["coldemail", "gtm"],
  subreddits: ["coldemail", "sales"],
  seedAccounts: [],
  audience: "GTM experts",
  voiceNotes: "plain",
};
const now = new Date("2026-11-27T12:00:00Z");

class FakeMindcase {
  readonly calls: { agent: string; params: Record<string, unknown> }[] = [];
  constructor(private readonly handler: (agent: string, params: Record<string, unknown>) => unknown[] | Error) {}
  run(agent: string, params: Record<string, unknown>): Promise<unknown[]> {
    this.calls.push({ agent, params });
    const result = this.handler(agent, params);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  }
}

describe.each(PLATFORMS)("mindcase %s mapping (real sample data)", (platform) => {
  it("maps every sample row into a valid collected post or skips it on purpose", () => {
    const spec = PLATFORM_SPECS[platform];
    const mapped = FIXTURES[platform].map((r) => spec.map(r)).filter((c) => c !== null);
    expect(mapped.length).toBeGreaterThan(0);
    for (const candidate of mapped) {
      const parsed = PostSchema.safeParse(candidate);
      expect(parsed.error?.issues ?? []).toEqual([]);
      expect(parsed.data?.platform).toBe(platform);
      expect(parsed.data?.source).toBe("collected");
    }
  });

  it("collects through the client and returns an ok batch", async () => {
    const fake = new FakeMindcase(() => FIXTURES[platform]);
    const batch = await new MindcaseCollector(platform, fake, () => now, 0).collect({ niche, limit: 30 });
    expect(batch.status).toBe("ok");
    expect(batch.posts.length).toBeGreaterThan(0);
    expect(fake.calls.every((c) => c.agent === PLATFORM_SPECS[platform].agent)).toBe(true);
  });
});

describe("mindcase collector behaviour", () => {
  it("builds platform-specific queries from the niche", async () => {
    const fake = new FakeMindcase(() => []);
    await new MindcaseCollector("x", fake, () => now).collect({ niche, limit: 30 });
    expect(fake.calls.map((c) => c.params["query"])).toEqual([
      "cold email min_faves:30 -filter:replies -internship -hiring -crypto since:2026-11-20",
      "linkedin outreach min_faves:30 -filter:replies -internship -hiring -crypto since:2026-11-20",
      "outbound sales min_faves:30 -filter:replies -internship -hiring -crypto since:2026-11-20",
    ]);
    const reddit = new FakeMindcase(() => []);
    await new MindcaseCollector("reddit", reddit, () => now).collect({ niche, limit: 30 });
    expect(reddit.calls.map((c) => [c.params["urls"] ?? "all", c.params["keyword"], c.params["timeRange"]])).toEqual([
      ["https://www.reddit.com/r/coldemail/", "cold email", "month"],
      ["https://www.reddit.com/r/sales/", "cold email", "month"],
      ["all", "cold email", "week"],
    ]);
  });

  it("drops X replies and retweets on purpose", () => {
    const spec = PLATFORM_SPECS.x;
    expect(spec.map({ tweetId: "1", isReply: true })).toBeNull();
    expect(spec.map({ tweetId: "2", retweetedTweetUrl: "https://x.com/a/status/1" })).toBeNull();
  });

  it("deduplicates posts returned by overlapping queries and respects the limit", async () => {
    const fake = new FakeMindcase(() => FIXTURES.linkedin);
    const batch = await new MindcaseCollector("linkedin", fake, () => now).collect({ niche, limit: 2 });
    expect(batch.posts.length).toBeLessThanOrEqual(2);
    expect(new Set(batch.posts.map((p) => p.externalId)).size).toBe(batch.posts.length);
  });

  it("keeps partial results when one call fails, and says so", async () => {
    let n = 0;
    const fake = new FakeMindcase(() => (++n === 2 ? new MindcaseError("failed", "upstream blocked", "linkedin/posts") : FIXTURES.linkedin));
    const batch = await new MindcaseCollector("linkedin", fake, () => now).collect({ niche, limit: 30 });
    expect(batch.status).toBe("ok");
    expect(batch.posts.length).toBeGreaterThan(0);
    expect(batch.error).toContain("1 of 3 calls failed");
    expect(batch.error).toContain('"linkedin outreach"');
  });

  it("names the failing subreddit so the Health page says what to fix", async () => {
    const fake = new FakeMindcase((_, params) => (String(params["urls"]).includes("/r/sales/") ? new MindcaseError("failed", "input could not be used", "reddit/posts") : FIXTURES.reddit));
    const batch = await new MindcaseCollector("reddit", fake, () => now).collect({ niche, limit: 30 });
    expect(batch.status).toBe("ok");
    expect(batch.error).toBe("1 of 3 calls failed. r/sales: input could not be used");
  });

  it("uses up to four subreddits and then one keyword search", async () => {
    const fake = new FakeMindcase(() => []);
    const wide = { ...niche, subreddits: ["a", "b", "c", "d", "e"] };
    await new MindcaseCollector("reddit", fake, () => now).collect({ niche: wide, limit: 30 });
    expect(fake.calls).toHaveLength(5);
  });

  it("reports failed when every call fails, and rate_limited when that is the cause", async () => {
    const failed = await new MindcaseCollector("linkedin", new FakeMindcase(() => new MindcaseError("failed", "boom", "a")), () => now).collect({ niche, limit: 30 });
    expect(failed).toMatchObject({ status: "failed", error: "boom" });
    const limited = await new MindcaseCollector("linkedin", new FakeMindcase(() => new MindcaseError("rate_limited", "slow down", "a")), () => now).collect({ niche, limit: 30 });
    expect(limited.status).toBe("rate_limited");
  });

  it("stops at once on a balance error instead of burning more calls", async () => {
    const fake = new FakeMindcase(() => new MindcaseError("balance", "no money", "a"));
    await new MindcaseCollector("linkedin", fake, () => now).collect({ niche, limit: 30 });
    expect(fake.calls).toHaveLength(1);
  });

  it("flags layout_changed when rows come back but none validate", async () => {
    const batch = await new MindcaseCollector("linkedin", new FakeMindcase(() => [{ unexpected: "shape" }]), () => now).collect({ niche, limit: 30 });
    expect(batch.status).toBe("layout_changed");
  });

  it("does not catch unexpected errors silently", async () => {
    const fake = new FakeMindcase(() => {
      throw new TypeError("bug");
    });
    await expect(new MindcaseCollector("x", fake, () => now).collect({ niche, limit: 5 })).rejects.toThrow("bug");
  });
});

describe("dropEmptyAndRepeats", () => {
  it("drops link-only posts and identical repeats, keeps short posts on video platforms", () => {
    const rows = [
      { text: "https://t.co/abc123" },
      { text: "A genuinely useful tip about cold email deliverability and warm-up." },
      { text: "a genuinely useful tip about cold email deliverability and warm-up.  " },
      { text: "Short but fine #fyp" },
    ];
    expect(dropEmptyAndRepeats(rows, 25).map((r) => r["text"])).toEqual(["A genuinely useful tip about cold email deliverability and warm-up."]);
    expect(dropEmptyAndRepeats(rows, 10).map((r) => r.text)).toEqual(["A genuinely useful tip about cold email deliverability and warm-up.", "Short but fine #fyp"]);
  });

  it("is applied by the collector so link-only X posts never reach ranking", async () => {
    const fake = new FakeMindcase(() => [
      { tweetId: "1", tweetUrl: "https://x.com/a/status/1", tweetText: "https://t.co/xyz", postedDate: "2026-11-26T10:00:00Z", likes: 50, author: { handle: "a" } },
      { tweetId: "2", tweetUrl: "https://x.com/b/status/2", tweetText: "Put your sending domain on a separate subdomain and warm it for 14 days.", postedDate: "2026-11-26T10:00:00Z", likes: 50, author: { handle: "b" } },
    ]);
    const batch = await new MindcaseCollector("x", fake, () => now).collect({ niche, limit: 30 });
    expect(batch.posts.map((p) => p.externalId)).toEqual(["2"]);
    expect(batch.invalidCount).toBe(0);
  });
});

describe("MindcasePostReader", () => {
  it("reads one post by URL through the platform's URL mode", async () => {
    const fake = new FakeMindcase(() => FIXTURES.tiktok);
    const post = await new MindcasePostReader(fake).read("tiktok", "https://www.tiktok.com/@khaby.lame/video/7670957230178503966");
    expect(fake.calls[0]).toEqual({ agent: "tiktok/posts", params: { postURLs: ["https://www.tiktok.com/@khaby.lame/video/7670957230178503966"] } });
    expect(post?.platform).toBe("tiktok");
  });
  it("returns null for platforms with no URL mode and when nothing valid comes back", async () => {
    expect(await new MindcasePostReader(new FakeMindcase(() => [])).read("threads", "https://www.threads.com/@a/post/b")).toBeNull();
    expect(await new MindcasePostReader(new FakeMindcase(() => [{ bad: 1 }])).read("x", "https://x.com/a/status/1")).toBeNull();
  });
});

describe("types", () => {
  it("exposes MindcaseClient as a collector dependency", () => {
    const client = new MindcaseClient({ apiKey: "k", fetch: () => Promise.reject(new Error("unused")) });
    expect(new MindcaseCollector("x", client).platform).toBe("x");
  });
});
