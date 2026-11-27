import type { CollectedBatch, CollectionPlan, Collector } from "@planner/application";
import type { Scraper } from "../../scrapling/types";
import { failedBatch, finalize, guard, looksLikeAuthWall, queriesFor, statusFor } from "../shared";
import { findTikTokItems, mapTikTokItem } from "./mapper";

export const TIKTOK_API_PATTERN = "api/(search/general/full|search/item|challenge/item_list|recommend/item_list)";
const AUTH_MARKERS = ["login-modal", "log in to tiktok"];

export class TikTokCollector implements Collector {
  readonly platform = "tiktok" as const;

  constructor(
    private readonly scraper: Scraper,
    private readonly stateFile?: string,
  ) {}

  collect(plan: CollectionPlan): Promise<CollectedBatch> {
    return guard(() => {
      const { keywords, hashtags } = queriesFor(plan.niche, 4);
      const urls = [
        ...keywords.map((k) => `https://www.tiktok.com/search/video?q=${encodeURIComponent(k)}`),
        ...hashtags.map((h) => `https://www.tiktok.com/tag/${encodeURIComponent(h)}`),
      ];

      return this.scraper.withBrowser(
        async (session) => {
          const items = [];
          let wall = false;
          for (const url of urls) {
            const page = await session.visit(url, { waitMs: 2500 });
            if (page.status === 429) return failedBatch("TikTok is rate limiting this server.", "rate_limited");
            const captured = await session.capturedJson(TIKTOK_API_PATTERN);
            const found = captured.flatMap((c) => findTikTokItems(c.json));
            if (found.length === 0 && looksLikeAuthWall(page.content, AUTH_MARKERS)) wall = true;
            items.push(...found);
          }
          if (items.length === 0 && wall) return failedBatch("TikTok asked for a login.", "needs_login");
          const { posts, invalidCount } = finalize(items.map(mapTikTokItem), items.length, plan.limit);
          return { status: statusFor(posts.length, invalidCount), posts, invalidCount };
        },
        this.stateFile ? { stateFile: this.stateFile } : {},
      );
    });
  }
}
