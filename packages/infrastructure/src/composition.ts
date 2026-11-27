import { createRng } from "@planner/domain";
import {
  BuildDailyTask,
  CollectPosts,
  ExpandNiche,
  RankPosts,
  type Clock,
  type Collector,
} from "@planner/application";
import { InstagramCollector } from "./collectors/instagram/collector";
import { LinkedInCollector } from "./collectors/linkedin/collector";
import { RedditCollector } from "./collectors/reddit/collector";
import { TikTokCollector } from "./collectors/tiktok/collector";
import { XCollector } from "./collectors/x/collector";
import type { Env } from "./config/env";
import { connect, type DbHandle } from "./db/client";
import {
  DrizzleAnalysisRepository,
  DrizzleCollectorRunRepository,
  DrizzleNicheRepository,
  DrizzlePlaybookRepository,
  DrizzlePostRepository,
  DrizzleSnapshotRepository,
  DrizzleTaskRepository,
} from "./db/repositories";
import { createEmbedder } from "./embeddings/factory";
import { ScraplingEnricher } from "./enrichment/enricher";
import { createGeminiClient } from "./llm/gemini";
import { LazyScraper } from "./scrapling/lazy";

export const systemClock: Clock = { now: () => new Date() };

export const createServices = (env: Env) => {
  const handle: DbHandle = connect(env.DATABASE_URL);
  const { db } = handle;
  const clock = systemClock;

  const posts = new DrizzlePostRepository(db);
  const snapshots = new DrizzleSnapshotRepository(db);
  const analyses = new DrizzleAnalysisRepository(db);
  const niche = new DrizzleNicheRepository(db);
  const runs = new DrizzleCollectorRunRepository(db, clock);
  const tasks = new DrizzleTaskRepository(db);
  const playbooks = new DrizzlePlaybookRepository(db);

  const scraper = new LazyScraper(env.SCRAPLING_MCP_URL, env.SCRAPLING_MCP_AUTH_TOKEN);
  const embedder = createEmbedder(env);
  const llm = createGeminiClient(env.LLM_MODEL);
  const state = (platform: string) => `${env.SCRAPLING_STATE_DIR}/${platform}.json`;

  const collectors: Collector[] = [
    new RedditCollector(scraper),
    new TikTokCollector(scraper, state("tiktok")),
    new XCollector(scraper, state("x")),
    new InstagramCollector(scraper, state("instagram")),
    new LinkedInCollector(scraper, clock, state("linkedin")),
  ];

  const rankPosts = new RankPosts({ posts, analyses, niche, llm, clock });

  return {
    handle,
    repositories: { posts, snapshots, analyses, niche, runs, tasks, playbooks },
    collectPosts: new CollectPosts({ collectors, posts, snapshots, runs, niche, embedder, clock }),
    rankPosts,
    buildDailyTask: new BuildDailyTask({
      tasks,
      runs,
      niche,
      playbooks,
      ranker: rankPosts,
      enricher: new ScraplingEnricher(scraper),
      llm,
      rng: createRng(Date.now()),
      clock,
    }),
    expandNiche: new ExpandNiche(llm),
    close: () => handle.close(),
  };
};

export type Services = ReturnType<typeof createServices>;
