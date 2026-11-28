import type { MediaType, NicheProfile, Platform } from "@planner/domain";
import { isRecord, metricsOf, num, pick, str, type Json } from "../collectors/shared";

export interface PlatformSpec {
  readonly platform: Platform;
  readonly agent: string;
  /**
   * The calls for one day. Each platform makes a single call, picking its query, hashtag or subreddit by `rotation`
   * (the day number), so every day looks at something different, and asks for `quota` records at most.
   */
  calls(niche: NicheProfile, quota: number, now: Date, rotation: number): Record<string, unknown>[];
  forUrl(url: string): Record<string, unknown> | null;
  map(row: unknown): Record<string, unknown> | null;
}

const isoDay = (now: Date, daysAgo: number): string => new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);

const date = (value: unknown): Date | undefined => {
  const text = str(value);
  if (!text) return undefined;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const compact = (value: unknown): number | undefined => {
  const text = str(value);
  if (!text) return num(value);
  const match = /([\d.,]+)\s*([KMB])?/i.exec(text);
  if (!match) return undefined;
  const base = Number((match[1] ?? "").replaceAll(",", ""));
  if (!Number.isFinite(base)) return undefined;
  const unit = (match[2] ?? "").toUpperCase();
  return Math.round(base * (unit === "K" ? 1e3 : unit === "M" ? 1e6 : unit === "B" ? 1e9 : 1));
};

const youtubeId = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  const match = /[?&]v=([^&]+)/.exec(url) ?? /\/shorts\/([^/?]+)/.exec(url);
  return match?.[1];
};

const first = (niche: NicheProfile, n: number): string[] => niche.keywords.slice(0, n);
const pickOne = <T>(items: readonly T[], rotation: number): T[] => (items.length === 0 ? [] : [items[((rotation % items.length) + items.length) % items.length] as T]);

const row = (value: unknown): Json | null => (isRecord(value) ? value : null);

const linkedin: PlatformSpec = {
  platform: "linkedin",
  agent: "linkedin/posts",
  calls: (niche, quota, _now, rotation) => pickOne(first(niche, 3), rotation).map((q) => ({ queries: q, maxResults: quota, postedLimit: "week", sortBy: "relevance" })),
  forUrl: (url) => ({ urls: url, maxResults: 1 }),
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    const media = str(r["postMediaType"]) ?? "";
    const mediaType: MediaType = /video/i.test(media) ? "video" : /image|photo/i.test(media) ? "image" : /doc|carousel/i.test(media) ? "carousel" : str(r["articleUrl"]) ? "link" : "text";
    return {
      platform: "linkedin",
      source: "collected",
      externalId: str(r["postId"]),
      url: str(r["postUrl"]),
      authorHandle: str(r["authorHandle"]) ?? str(r["authorName"]),
      authorFollowers: num(r["authorFollowers"]),
      text: str(r["postText"]) ?? "",
      mediaType,
      postedAt: date(r["postedDate"]),
      metrics: metricsOf({ likes: num(r["reactions"]), comments: num(r["comments"]), shares: num(r["shares"]) }),
    };
  },
};

const x: PlatformSpec = {
  platform: "x",
  agent: "twitter/tweets",
  calls: (niche, quota, now, rotation) =>
    pickOne(first(niche, 3), rotation).map((q) => ({ query: `${q} min_faves:30 -filter:replies -internship -hiring -crypto since:${isoDay(now, 7)}`, maxResults: quota })),
  forUrl: (url) => ({ inputs: url, maxResults: 1 }),
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    if (r["isReply"] === true || str(r["retweetedTweetUrl"])) return null;
    const handle = str(pick(r, "author", "handle"));
    const hasMedia = Array.isArray(r["tweetMedia"]) && r["tweetMedia"].length > 0;
    const hasVideo = hasMedia && (r["tweetMedia"] as unknown[]).some((m) => str(pick(m, "videoUrl")) !== undefined);
    return {
      platform: "x",
      source: "collected",
      externalId: str(r["tweetId"]),
      url: str(r["tweetUrl"]),
      authorHandle: handle,
      authorFollowers: num(pick(r, "author", "followers")),
      text: str(r["tweetText"]) ?? "",
      mediaType: hasVideo ? "video" : hasMedia ? "image" : "text",
      postedAt: date(r["postedDate"]),
      metrics: metricsOf({
        views: num(r["views"]),
        likes: num(r["likes"]),
        comments: num(r["replies"]),
        shares: (num(r["retweets"]) ?? 0) + (num(r["quotes"]) ?? 0),
        saves: num(r["bookmarks"]),
      }),
    };
  },
};

const reddit: PlatformSpec = {
  platform: "reddit",
  agent: "reddit/posts",
  calls: (niche, quota, _now, rotation) => {
    const keyword = niche.keywords[0];
    const slots: Record<string, unknown>[] = [
      ...niche.subreddits.slice(0, 4).map((s) => ({ urls: `https://www.reddit.com/r/${s}/`, ...(keyword ? { keyword } : {}), sortBy: "top", timeRange: "week", maxResults: quota })),
      ...(keyword ? [{ keyword, sortBy: "top", timeRange: "week", maxResults: quota }] : []),
    ];
    return pickOne(slots, rotation);
  },
  forUrl: (url) => ({ urls: url, maxResults: 1 }),
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    if (r["over18"] === true || (str(r["type"]) !== undefined && str(r["type"])?.toLowerCase() !== "post")) return null;
    const title = str(r["title"]) ?? "";
    const body = str(r["body"]) ?? "";
    return {
      platform: "reddit",
      source: "collected",
      externalId: str(r["redditId"]),
      url: str(r["redditUrl"]),
      authorHandle: str(r["author"]),
      text: [title, body].filter((s) => s.length > 0).join("\n\n"),
      mediaType: r["gallery"] ? "image" : str(r["externalLink"]) ? "link" : "text",
      postedAt: date(r["posted"]),
      metrics: metricsOf({ likes: num(r["upvotes"]), comments: num(r["commentCount"]) }),
    };
  },
};

const instagram: PlatformSpec = {
  platform: "instagram",
  agent: "instagram/posts",
  calls: (niche, quota, now, rotation) =>
    pickOne(
      [
        ...niche.hashtags.slice(0, 2).map((h) => ({ hashtags: h, maxResults: quota, onlyPostsNewerThan: isoDay(now, 14) })),
        ...first(niche, 2).map((q) => ({ query: q, maxPages: 1, maxResults: quota })),
      ],
      rotation,
    ),
  forUrl: (url) => ({ postUrls: [url] }),
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    const format = str(r["contentFormat"]) ?? "";
    const type = str(r["type"]) ?? "";
    const mediaType: MediaType = /reel/i.test(format) || /video/i.test(type) ? "video" : /sidecar|carousel/i.test(format + type) ? "carousel" : "image";
    return {
      platform: "instagram",
      source: "collected",
      externalId: str(r["postUrl"])?.match(/\/(?:p|reel|reels)\/([^/?]+)/)?.[1] ?? str(r["postUrl"]),
      url: str(r["postUrl"]),
      authorHandle: str(r["authorUsername"]),
      text: str(r["caption"]) ?? "",
      mediaType,
      postedAt: date(r["posted"]),
      metrics: metricsOf({
        views: num(r["views"]) ?? num(r["plays"]),
        likes: r["likesHidden"] === true ? undefined : num(r["likes"]),
        comments: num(r["comments"]),
        shares: num(r["shares"]),
      }),
    };
  },
};

const tiktok: PlatformSpec = {
  platform: "tiktok",
  agent: "tiktok/posts",
  calls: (niche, quota, _now, rotation) =>
    pickOne(
      [...first(niche, 2).map((q) => ({ searchQueries: `B2B ${q}`, resultsPerPage: quota })), ...niche.hashtags.slice(0, 1).map((h) => ({ hashtags: h, resultsPerPage: quota }))],
      rotation,
    ),
  forUrl: (url) => ({ postURLs: [url] }),
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    if (r["isAd"] === true) return null;
    const profile = str(pick(r, "author", "profileUrl"));
    const handle = profile?.match(/@([^/?]+)/)?.[1] ?? str(pick(r, "author", "displayName"));
    const url = str(r["postUrl"]);
    return {
      platform: "tiktok",
      source: "collected",
      externalId: url?.match(/\/(?:video|photo)\/(\d+)/)?.[1] ?? url,
      url,
      authorHandle: handle,
      authorFollowers: num(pick(r, "author", "followers")),
      text: str(r["caption"]) ?? "",
      mediaType: r["isSlideshow"] === true ? "carousel" : "video",
      postedAt: date(r["postedDate"]),
      metrics: metricsOf({ views: num(r["views"]), likes: num(r["likes"]), comments: num(r["comments"]), shares: num(r["shares"]), saves: num(r["saves"]) }),
    };
  },
};

const youtube: PlatformSpec = {
  platform: "youtube",
  agent: "youtube/videos",
  calls: (niche, quota, now, rotation) => pickOne(first(niche, 2), rotation).map((q) => ({ query: q, maxResults: quota, onlyVideosNewerThan: isoDay(now, 30) })),
  forUrl: (url) => ({ urls: [url] }),
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    if (r["isLive"] === true) return null;
    const url = str(r["videoUrl"]);
    const title = str(r["title"]) ?? "";
    const description = str(r["description"]) ?? "";
    return {
      platform: "youtube",
      source: "collected",
      externalId: youtubeId(url) ?? url,
      url,
      authorHandle: str(r["channelHandle"]) ?? str(r["channel"]),
      authorFollowers: compact(r["subscribers"]),
      text: [title, description.slice(0, 600)].filter((s) => s.length > 0).join("\n\n"),
      mediaType: "video",
      postedAt: date(r["published"]),
      metrics: metricsOf({ views: num(r["views"]), likes: num(r["likes"]), comments: num(r["comments"]) }),
    };
  },
};

const threads: PlatformSpec = {
  platform: "threads",
  agent: "threads/posts",
  calls: (niche, quota, now, rotation) => pickOne(first(niche, 3), rotation).map((q) => ({ queries: [q], maxResults: quota, postedAfter: isoDay(now, 14) })),
  forUrl: () => null,
  map: (value) => {
    const r = row(value);
    if (!r) return null;
    if (r["isReply"] === true || r["isRepost"] === true) return null;
    return {
      platform: "threads",
      source: "collected",
      externalId: str(r["postId"]),
      url: str(r["postUrl"]),
      authorHandle: str(r["authorUsername"]),
      text: str(r["text"]) ?? "",
      mediaType: /video/i.test(str(r["type"]) ?? "") ? "video" : /image|photo/i.test(str(r["type"]) ?? "") ? "image" : "text",
      postedAt: date(r["posted"]),
      metrics: metricsOf({
        views: num(r["views"]),
        likes: r["likesHidden"] === true ? undefined : num(r["likes"]),
        comments: num(r["replies"]),
        shares: (num(r["reposts"]) ?? 0) + (num(r["quotes"]) ?? 0),
      }),
    };
  },
};

export const PLATFORM_SPECS: Readonly<Record<Platform, PlatformSpec>> = { linkedin, x, reddit, instagram, tiktok, youtube, threads };
