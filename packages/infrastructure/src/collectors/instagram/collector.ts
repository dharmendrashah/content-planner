import type { CollectedBatch, CollectionPlan, Collector } from "@planner/application";
import type { Scraper } from "../../scrapling/types";
import { failedBatch, finalize, guard, looksLikeAuthWall, queriesFor, statusFor } from "../shared";
import { findInstagramMedia, mapInstagramMedia } from "./mapper";

export const INSTAGRAM_API_PATTERN = "(api/v1/tags/web_info|graphql/query|api/v1/clips|api/v1/fbsearch)";
const AUTH_MARKERS = ["accounts/login", "log in to instagram", "login to instagram"];

export class InstagramCollector implements Collector {
  readonly platform = "instagram" as const;

  constructor(
    private readonly scraper: Scraper,
    private readonly stateFile?: string,
  ) {}

  collect(plan: CollectionPlan): Promise<CollectedBatch> {
    return guard(() => {
      const { hashtags } = queriesFor(plan.niche, 4);
      const urls = hashtags.map((h) => `https://www.instagram.com/explore/tags/${encodeURIComponent(h)}/`);

      return this.scraper.withBrowser(
        async (session) => {
          const media = [];
          let wall = false;
          for (const url of urls) {
            const page = await session.visit(url, { waitMs: 3000 });
            if (page.status === 429) return failedBatch("Instagram is rate limiting this session.", "rate_limited");
            const captured = await session.capturedJson(INSTAGRAM_API_PATTERN);
            const found = captured.flatMap((c) => findInstagramMedia(c.json));
            if (found.length === 0 && looksLikeAuthWall(page.content, AUTH_MARKERS)) wall = true;
            media.push(...found);
          }
          if (media.length === 0 && wall) return failedBatch("Instagram asked for a login.", "needs_login");
          const { posts, invalidCount } = finalize(media.map(mapInstagramMedia), media.length, plan.limit);
          return { status: statusFor(posts.length, invalidCount), posts, invalidCount };
        },
        this.stateFile ? { stateFile: this.stateFile } : {},
      );
    });
  }
}
