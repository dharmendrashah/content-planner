import type { CollectedBatch, CollectionPlan, Collector } from "@planner/application";
import type { Scraper } from "../../scrapling/types";
import { failedBatch, finalize, guard, looksLikeAuthWall, queriesFor, statusFor } from "../shared";
import { findTweets, mapTweet } from "./mapper";

export const X_API_PATTERN = "graphql/.*/SearchTimeline";
const AUTH_MARKERS = ["/i/flow/login", "sign in to x", "log in to x"];

export class XCollector implements Collector {
  readonly platform = "x" as const;

  constructor(
    private readonly scraper: Scraper,
    private readonly stateFile?: string,
  ) {}

  collect(plan: CollectionPlan): Promise<CollectedBatch> {
    return guard(() => {
      const { keywords, hashtags } = queriesFor(plan.niche, 3);
      const queries = [...keywords, ...hashtags.map((h) => `#${h}`)];

      return this.scraper.withBrowser(
        async (session) => {
          const tweets = [];
          let wall = false;
          for (const query of queries) {
            const page = await session.visit(`https://x.com/search?q=${encodeURIComponent(`${query} min_faves:50`)}&f=top`, {
              waitMs: 3000,
            });
            if (page.status === 429) return failedBatch("X is rate limiting this session.", "rate_limited");
            const captured = await session.capturedJson(X_API_PATTERN);
            const found = captured.flatMap((c) => findTweets(c.json));
            if (found.length === 0 && looksLikeAuthWall(page.content, AUTH_MARKERS)) wall = true;
            tweets.push(...found);
          }
          if (tweets.length === 0 && wall) return failedBatch("X asked for a login.", "needs_login");
          const { posts, invalidCount } = finalize(tweets.map(mapTweet), tweets.length, plan.limit);
          return { status: statusFor(posts.length, invalidCount), posts, invalidCount };
        },
        this.stateFile ? { stateFile: this.stateFile } : {},
      );
    });
  }
}
