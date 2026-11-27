import { describe, expect, it } from "vitest";
import { FakeScraper } from "../scrapling/testing";
import { contractNiche, runCollectorContract } from "./contract";
import { InstagramCollector } from "./instagram/collector";
import { findInstagramMedia, mapInstagramMedia } from "./instagram/mapper";
import { LinkedInCollector } from "./linkedin/collector";
import { findLinkedInPosts, mapLinkedInPost } from "./linkedin/mapper";
import { TikTokCollector } from "./tiktok/collector";
import { findTikTokItems, mapTikTokItem } from "./tiktok/mapper";
import { XCollector } from "./x/collector";
import { findTweets, mapTweet } from "./x/mapper";
import tiktokFixture from "./tiktok/fixtures/item_list.json";
import xFixture from "./x/fixtures/search_timeline.json";
import instagramFixture from "./instagram/fixtures/tag_web_info.json";
import linkedinFixture from "./linkedin/fixtures/voyager_search.json";

const clock = { now: () => new Date("2026-11-27T12:00:00Z") };
const capture = (json: unknown) => [{ url: "https://example.com/api", status: 200, json }];
const garbageCapture = capture({ data: [{ nothing: "useful" }] });

const loginPage = (marker: string) => ({
  page: { status: 200, content: `<html>${marker}</html>` },
  captured: [] as never[],
});

runCollectorContract({
  name: "tiktok",
  make: (s) => new TikTokCollector(s),
  ok: { captured: capture(tiktokFixture) },
  garbage: { captured: garbageCapture },
  authWall: loginPage("Log in to TikTok"),
});

runCollectorContract({
  name: "x",
  make: (s) => new XCollector(s),
  ok: { captured: capture(xFixture) },
  garbage: { captured: garbageCapture },
  authWall: loginPage("/i/flow/login"),
});

runCollectorContract({
  name: "instagram",
  make: (s) => new InstagramCollector(s),
  ok: { captured: capture(instagramFixture) },
  garbage: { captured: garbageCapture },
  authWall: loginPage("accounts/login"),
});

runCollectorContract({
  name: "linkedin",
  make: (s) => new LinkedInCollector(s, clock),
  ok: { captured: capture(linkedinFixture) },
  garbage: { captured: garbageCapture },
  authWall: loginPage("linkedin.com/login"),
});

describe("tiktok mapper", () => {
  it("maps stats to metrics and builds the canonical URL", () => {
    const [first] = findTikTokItems(tiktokFixture);
    expect(first && mapTikTokItem(first)).toMatchObject({
      externalId: "7301000000000000001",
      url: "https://www.tiktok.com/@agent.builder/video/7301000000000000001",
      authorFollowers: 12400,
      mediaType: "video",
      metrics: { views: 884000, likes: 61200, comments: 1900, shares: 4300, saves: 9800 },
    });
  });
  it("visits search and hashtag pages for the niche", async () => {
    const scraper = new FakeScraper({ captured: capture(tiktokFixture) });
    await new TikTokCollector(scraper, "state/tiktok.json").collect({ niche: contractNiche, limit: 10 });
    expect(scraper.visited).toEqual([
      "https://www.tiktok.com/search/video?q=ai%20agents",
      "https://www.tiktok.com/tag/buildinpublic",
    ]);
    expect(scraper.browserOptions[0]).toEqual({ stateFile: "state/tiktok.json" });
  });
});

describe("x mapper", () => {
  it("finds tweets anywhere in the response and reads both user shapes", () => {
    const tweets = findTweets(xFixture);
    expect(tweets).toHaveLength(2);
    const mapped = tweets.map(mapTweet);
    expect(mapped[0]).toMatchObject({
      authorHandle: "levelsio",
      url: "https://x.com/levelsio/status/1850000000000000001",
      authorFollowers: 640000,
      mediaType: "text",
      metrics: { views: 182000, likes: 5400, comments: 310, shares: 500, saves: 1200 },
    });
    expect(mapped[1]).toMatchObject({ authorHandle: "smallmaker", mediaType: "image" });
  });
});

describe("instagram mapper", () => {
  it("distinguishes reels from carousels and builds URLs", () => {
    const mapped = findInstagramMedia(instagramFixture).map(mapInstagramMedia);
    expect(mapped).toHaveLength(2);
    expect(mapped[0]).toMatchObject({
      url: "https://www.instagram.com/reel/C1aBcDeFg/",
      mediaType: "video",
      metrics: { views: 1240000, likes: 48200, comments: 902, shares: 3100 },
    });
    expect(mapped[1]).toMatchObject({ url: "https://www.instagram.com/p/C1hIjKlMn/", mediaType: "carousel" });
  });
});

describe("linkedin mapper", () => {
  it("reads counts, converts relative age to a date, and skips incomplete posts via validation", () => {
    const nodes = findLinkedInPosts(linkedinFixture);
    const first = mapLinkedInPost(nodes[0] ?? {}, clock.now());
    expect(first).toMatchObject({
      externalId: "7300000000000000001",
      url: "https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001/",
      authorHandle: "Priya Shah",
      metrics: { likes: 5400, comments: 410, shares: 120 },
    });
    expect((first["postedAt"] as Date).toISOString()).toBe("2026-11-24T12:00:00.000Z");
  });

  it("drops a post with no author or date and counts it as invalid", async () => {
    const scraper = new FakeScraper({ captured: capture(linkedinFixture) });
    const batch = await new LinkedInCollector(scraper, clock).collect({ niche: contractNiche, limit: 10 });
    expect(batch.posts).toHaveLength(2);
    expect(batch.invalidCount).toBeGreaterThan(0);
  });
});
