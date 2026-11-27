import { describe, expect, it } from "vitest";
import { FakeScraper } from "../../scrapling/testing";
import { contractNiche, runCollectorContract } from "../contract";
import { RedditCollector } from "./collector";
import { extractListingChildren, mapRedditChild } from "./mapper";
import listing from "./fixtures/listing.json";

const body = JSON.stringify(listing);

runCollectorContract({
  name: "reddit",
  make: (scraper) => new RedditCollector(scraper),
  ok: { http: { status: 200, body } },
  garbage: { http: { status: 200, body: '{"data":{"children":[{"data":{"id":"x"}}]}}' } },
});

describe("mapRedditChild", () => {
  const children = extractListingChildren(listing);

  it("maps a self post to text with engagement metrics", () => {
    expect(mapRedditChild(children[0])).toMatchObject({
      platform: "reddit",
      externalId: "1abc23",
      url: "https://www.reddit.com/r/SaaS/comments/1abc23/i_stopped_planning_and_just_shipped/",
      authorHandle: "indie_dev",
      mediaType: "text",
      metrics: { likes: 1840, comments: 212, shares: 6 },
    });
  });

  it("skips stickied posts", () => {
    expect(mapRedditChild(children[1])).toBeNull();
  });

  it("maps image posts", () => {
    expect(mapRedditChild(children[2])).toMatchObject({ mediaType: "image" });
  });
});

describe("RedditCollector", () => {
  it("builds subreddit and keyword URLs from the niche", async () => {
    const scraper = new FakeScraper({ http: { status: 200, body } });
    await new RedditCollector(scraper).collect({ niche: contractNiche, limit: 50 });
    expect(scraper.httpCalls).toEqual([
      "https://www.reddit.com/r/SaaS/top.json?t=week&limit=50",
      "https://www.reddit.com/search.json?q=ai%20agents&sort=top&t=week&limit=25",
    ]);
  });

  it("counts invalid entries and excludes the broken and stickied ones", async () => {
    const scraper = new FakeScraper({ http: { status: 200, body } });
    const batch = await new RedditCollector(scraper).collect({ niche: contractNiche, limit: 50 });
    expect(batch.posts.map((p) => p.externalId)).toEqual(["1abc23", "1ghi67"]);
    expect(batch.invalidCount).toBeGreaterThan(0);
  });

  it("reports rate limiting", async () => {
    const scraper = new FakeScraper({ http: { status: 429, body: "" } });
    const batch = await new RedditCollector(scraper).collect({ niche: contractNiche, limit: 10 });
    expect(batch.status).toBe("rate_limited");
  });

  it("tells the user how to fix a 403 block", async () => {
    const scraper = new FakeScraper({ http: { status: 403, body: "You've been blocked by network security." } });
    const batch = await new RedditCollector(scraper).collect({ niche: contractNiche, limit: 10 });
    expect(batch.status).toBe("failed");
    expect(batch.error).toContain("REDDIT_CLIENT_ID");
  });

  it("explains a block page instead of crashing", async () => {
    const scraper = new FakeScraper({ http: { status: 200, body: "<html>blocked</html>" } });
    const batch = await new RedditCollector(scraper).collect({ niche: contractNiche, limit: 10 });
    expect(batch.status).toBe("failed");
    expect(batch.error).toContain("not JSON");
  });
});
