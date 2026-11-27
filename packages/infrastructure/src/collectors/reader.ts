import { type Clock, type OwnPostReader } from "@planner/application";
import { type Platform, type Post, PostSchema } from "@planner/domain";
import type { HttpGetter, Scraper } from "../scrapling/types";
import { INSTAGRAM_API_PATTERN } from "./instagram/collector";
import { findInstagramMedia, mapInstagramMedia } from "./instagram/mapper";
import { LINKEDIN_API_PATTERN } from "./linkedin/collector";
import { findLinkedInPosts, mapLinkedInPost } from "./linkedin/mapper";
import { extractListingChildren, mapRedditChild } from "./reddit/mapper";
import { TIKTOK_API_PATTERN } from "./tiktok/collector";
import { findTikTokItems, mapTikTokItem } from "./tiktok/mapper";
import { X_API_PATTERN } from "./x/collector";
import { findTweets, mapTweet } from "./x/mapper";
import type { Json } from "./shared";

type BrowserPlatform = "tiktok" | "x" | "instagram" | "linkedin";

const asPost = (candidate: unknown): Post | null => {
  const parsed = PostSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
};

const firstJson = (body: string): unknown => {
  const start = body.search(/[[{]/);
  if (start === -1) return null;
  try {
    return JSON.parse(body.slice(start));
  } catch {
    return null;
  }
};

export class PlatformPostReader implements OwnPostReader {
  constructor(
    private readonly scraper: Scraper,
    private readonly clock: Clock,
    private readonly stateFile: (platform: Platform) => string,
    private readonly redditHttp: HttpGetter = scraper,
  ) {}

  async read(platform: Platform, url: string): Promise<Post | null> {
    if (platform === "reddit") return this.readReddit(url);
    if (platform === "youtube" || platform === "threads") return null;
    return this.readInBrowser(platform, url);
  }

  private async readReddit(url: string): Promise<Post | null> {
    const response = await this.redditHttp.httpGet(`${url.replace(/\/$/, "")}.json?limit=1`, {
      "user-agent": "planner/0.1 (personal research tool)",
    });
    if (response.status >= 400) return null;
    const payload = firstJson(response.body);
    const listing: unknown = Array.isArray(payload) ? payload[0] : payload;
    const mapped = mapRedditChild(extractListingChildren(listing)[0]);
    return mapped ? asPost(mapped) : null;
  }

  private readInBrowser(platform: BrowserPlatform, url: string): Promise<Post | null> {
    const pattern = {
      tiktok: TIKTOK_API_PATTERN,
      x: X_API_PATTERN,
      instagram: INSTAGRAM_API_PATTERN,
      linkedin: LINKEDIN_API_PATTERN,
    }[platform];

    return this.scraper.withBrowser(
      async (session) => {
        await session.visit(url, { waitMs: 3000 });
        const captured = await session.capturedJson(`${pattern}|TweetDetail|graphql`);
        const candidates = captured.flatMap((c): Record<string, unknown>[] => this.mapAll(platform, c.json));
        const match = candidates.find((c) => typeof c["externalId"] === "string" && url.includes(c["externalId"]));
        return match ? asPost(match) : null;
      },
      { stateFile: this.stateFile(platform) },
    );
  }

  private mapAll(platform: BrowserPlatform, json: unknown): Record<string, unknown>[] {
    const now = this.clock.now();
    switch (platform) {
      case "tiktok":
        return findTikTokItems(json).map((n: Json) => mapTikTokItem(n));
      case "x":
        return findTweets(json).map((n: Json) => mapTweet(n));
      case "instagram":
        return findInstagramMedia(json).map((n: Json) => mapInstagramMedia(n));
      case "linkedin":
        return findLinkedInPosts(json).map((n: Json) => mapLinkedInPost(n, now));
    }
  }
}
