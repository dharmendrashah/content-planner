import type { CollectedBatch, CollectionPlan, Collector, Clock } from "@planner/application";
import type { Scraper } from "../../scrapling/types";
import { failedBatch, finalize, guard, looksLikeAuthWall, queriesFor, statusFor } from "../shared";
import { findLinkedInPosts, mapLinkedInPost } from "./mapper";

export const LINKEDIN_API_PATTERN = "voyager/api/(graphql|search)";
const AUTH_MARKERS = ["linkedin.com/login", "sign in to linkedin", "authwall"];
const MAX_QUERIES = 2;

export class LinkedInCollector implements Collector {
  readonly platform = "linkedin" as const;

  constructor(
    private readonly scraper: Scraper,
    private readonly clock: Clock,
    private readonly stateFile?: string,
  ) {}

  collect(plan: CollectionPlan): Promise<CollectedBatch> {
    return guard(() => {
      const { keywords } = queriesFor(plan.niche, MAX_QUERIES);
      const now = this.clock.now();

      return this.scraper.withBrowser(
        async (session) => {
          const nodes = [];
          let wall = false;
          for (const keyword of keywords) {
            const url = `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(keyword)}&sortBy=%22relevance%22`;
            const page = await session.visit(url, { waitMs: 4000 });
            if (page.status === 429 || page.status === 999) {
              return failedBatch("LinkedIn is rate limiting this session.", "rate_limited");
            }
            const captured = await session.capturedJson(LINKEDIN_API_PATTERN);
            const found = captured.flatMap((c) => findLinkedInPosts(c.json));
            if (found.length === 0 && looksLikeAuthWall(page.content, AUTH_MARKERS)) wall = true;
            nodes.push(...found);
          }
          if (nodes.length === 0 && wall) return failedBatch("LinkedIn asked for a login.", "needs_login");
          const { posts, invalidCount } = finalize(nodes.map((n) => mapLinkedInPost(n, now)), nodes.length, plan.limit);
          return { status: statusFor(posts.length, invalidCount), posts, invalidCount };
        },
        this.stateFile ? { stateFile: this.stateFile } : {},
      );
    });
  }
}
