import type { Enricher, Enrichment, StoredPost } from "@planner/application";
import type { Platform } from "@planner/domain";
import type { HttpGetter } from "../scrapling/types";
import { isRecord, pick, str } from "../collectors/shared";

const ALLOWED_HOSTS: Readonly<Record<Platform, readonly string[]>> = {
  reddit: ["www.reddit.com", "reddit.com"],
  x: ["x.com", "twitter.com"],
  linkedin: ["www.linkedin.com", "linkedin.com"],
  instagram: ["www.instagram.com", "instagram.com"],
  tiktok: ["www.tiktok.com", "tiktok.com"],
  youtube: ["www.youtube.com", "youtube.com", "youtu.be"],
  threads: ["www.threads.com", "threads.com", "www.threads.net", "threads.net"],
};

export class DisallowedUrlError extends Error {
  constructor(url: string) {
    super(`Refusing to fetch ${url}: host is not allowed for this platform.`);
    this.name = "DisallowedUrlError";
  }
}

export const assertAllowedUrl = (platform: Platform, url: string): void => {
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return "";
    }
  })();
  if (!ALLOWED_HOSTS[platform].includes(host)) throw new DisallowedUrlError(url);
};

const MAX_COMMENTS = 8;

const redditComments = (payload: unknown): string[] => {
  if (!Array.isArray(payload)) return [];
  const children = pick(payload[1], "data", "children");
  if (!Array.isArray(children)) return [];
  return children
    .map((child) => (isRecord(child) ? str(pick(child, "data", "body")) : undefined))
    .filter((body): body is string => body !== undefined)
    .slice(0, MAX_COMMENTS);
};

export class ScraplingEnricher implements Enricher {
  constructor(private readonly scraper: HttpGetter) {}

  async enrich(post: StoredPost): Promise<Enrichment> {
    assertAllowedUrl(post.platform, post.url);
    const base: Enrichment = { fullText: post.text, topComments: [], transcript: null };
    if (post.platform !== "reddit") return base;

    const response = await this.scraper.httpGet(`${post.url.replace(/\/$/, "")}.json?limit=15&sort=top`, {
      "user-agent": "planner/0.1 (personal research tool)",
    });
    if (response.status >= 400) return base;
    const start = response.body.indexOf("[");
    if (start === -1) return base;
    try {
      return { ...base, topComments: redditComments(JSON.parse(response.body.slice(start))) };
    } catch {
      return base;
    }
  }
}
