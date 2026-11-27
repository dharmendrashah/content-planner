import type { CollectedBatch, CollectionPlan, Collector } from "@planner/application";
import type { HttpGetter } from "../../scrapling/types";
import { failedBatch, finalize, guard, statusFor } from "../shared";
import { extractListingChildren, mapRedditChild } from "./mapper";

const MAX_REQUESTS = 10;
const HEADERS = { "user-agent": "planner/0.1 (personal research tool)", accept: "application/json" };

const parseJson = (body: string): unknown => {
  const start = body.indexOf("{");
  if (start === -1) throw new Error("not json");
  return JSON.parse(body.slice(start));
};

export class RedditCollector implements Collector {
  readonly platform = "reddit" as const;

  constructor(private readonly scraper: HttpGetter) {}

  collect(plan: CollectionPlan): Promise<CollectedBatch> {
    return guard(async () => {
      const urls = [
        ...plan.niche.subreddits.map((s) => `https://www.reddit.com/r/${encodeURIComponent(s)}/top.json?t=week&limit=50`),
        ...plan.niche.keywords.map(
          (k) => `https://www.reddit.com/search.json?q=${encodeURIComponent(k)}&sort=top&t=week&limit=25`,
        ),
      ].slice(0, MAX_REQUESTS);

      const candidates: unknown[] = [];

      for (const url of urls) {
        const response = await this.scraper.httpGet(url, HEADERS);
        if (response.status === 429) return failedBatch("Reddit is rate limiting this server.", "rate_limited");
        if (response.status === 403) {
          return failedBatch(
            "Reddit blocked this server. Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET to use the official API.",
          );
        }
        if (response.status >= 400) return failedBatch(`Reddit returned HTTP ${response.status}.`);

        let payload: unknown;
        try {
          payload = parseJson(response.body);
        } catch {
          return failedBatch("Reddit returned a page that is not JSON. The server may be blocked.");
        }
        for (const child of extractListingChildren(payload)) {
          const mapped = mapRedditChild(child);
          if (mapped) candidates.push(mapped);
        }
      }

      const { posts, invalidCount } = finalize(candidates, candidates.length, plan.limit);
      return { status: statusFor(posts.length, invalidCount), posts, invalidCount };
    });
  }
}
