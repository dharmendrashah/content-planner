import { createRng, type User } from "@planner/domain";
import {
  AgentTools,
  BuildDailyTask,
  CollectPosts,
  ExpandNiche,
  JudgedBriefReviewer,
  LlmJudge,
  GenerateSamples,
  GradedRankPosts,
  ManageApiTokens,
  SignInUser,
  JudgedSampleReviewer,
  PostGrader,
  WriteSamples,
  RecordPostedLink,
  SkipTask,
  TrackPostMetrics,
  UpdatePlaybook,
  type Clock,
  type Collector,
} from "@planner/application";
import { InstagramCollector } from "./collectors/instagram/collector";
import { LinkedInCollector } from "./collectors/linkedin/collector";
import { PlatformPostReader } from "./collectors/reader";
import { MindcaseClient } from "./mindcase/client";
import { planQuotas } from "./mindcase/budget";
import { MindcaseCollector } from "./mindcase/collector";
import { MindcasePostReader } from "./mindcase/reader";
import { PLATFORMS } from "@planner/domain";
import { RedditApiClient } from "./collectors/reddit/api";
import { RedditCollector } from "./collectors/reddit/collector";
import { TikTokCollector } from "./collectors/tiktok/collector";
import { XCollector } from "./collectors/x/collector";
import type { Env } from "./config/env";
import { connect, type DbHandle } from "./db/client";
import {
  DrizzleApiTokenRepository,
  DrizzleAnalysisRepository,
  DrizzleCollectorRunRepository,
  DrizzleLearningRepository,
  DrizzleNicheRepository,
  DrizzlePlaybookRepository,
  DrizzlePostRepository,
  DrizzleSnapshotRepository,
  DrizzleTaskRepository,
  DrizzleUserRepository,
} from "./db/repositories";
import { createEmbedder } from "./embeddings/factory";
import { ScraplingEnricher } from "./enrichment/enricher";
import { createGeminiClient } from "./llm/gemini";
import { startBossClient } from "./queue/jobs";
import { LazyTrackingScheduler } from "./queue/tracking";
import { LazyScraper } from "./scrapling/lazy";

export const systemClock: Clock = { now: () => new Date() };

export const createServices = (env: Env) => {
  const handle: DbHandle = connect(env.DATABASE_URL, env.DB_POOL_MAX);
  const { db } = handle;
  const clock = systemClock;

  // Shared by everyone: accounts, the one corpus of posts' metrics, and the clients that talk to other services.
  const users = new DrizzleUserRepository(db, env.SCHEDULE_TZ);
  const snapshots = new DrizzleSnapshotRepository(db);
  const signIn = new SignInUser({
    users,
    ownerEmail: env.OWNER_EMAIL ?? "",
    adminGroup: env.ADMIN_GROUP,
    maxUsers: env.MAX_USERS,
    clock,
  });

  const apiTokens = new ManageApiTokens({ tokens: new DrizzleApiTokenRepository(db), clock, maxPerUser: 5 });

  const scraper = new LazyScraper(env.SCRAPLING_MCP_URL, env.SCRAPLING_MCP_AUTH_TOKEN);
  const embedder = createEmbedder(env);
  const llm = createGeminiClient(env.LLM_MODEL);
  const redditHttp =
    env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET
      ? new RedditApiClient({ clientId: env.REDDIT_CLIENT_ID, clientSecret: env.REDDIT_CLIENT_SECRET })
      : scraper;
  const state = (platform: string) => `${env.SCRAPLING_STATE_DIR}/${platform}.json`;

  const mindcase = env.MINDCASE_API_KEY ? new MindcaseClient({ apiKey: env.MINDCASE_API_KEY }) : null;
  const collectors: Collector[] = mindcase
    ? PLATFORMS.map((platform) => new MindcaseCollector(platform, mindcase))
    : [
        new RedditCollector(redditHttp),
        new TikTokCollector(scraper, state("tiktok")),
        new XCollector(scraper, state("x")),
        new InstagramCollector(scraper, state("instagram")),
        new LinkedInCollector(scraper, clock, state("linkedin")),
      ];
  const judge = new LlmJudge(createGeminiClient(env.JUDGE_MODEL), 7, () => clock.now());

  const reader = mindcase ? new MindcasePostReader(mindcase) : new PlatformPostReader(scraper, clock, (platform) => state(platform), redditHttp);
  const startQueue = () => startBossClient(env.DATABASE_URL);

  /** Everything one person's work needs. Each repository is bound to that person, so nothing here can read another's data. */
  const buildFor = ({ id: userId, timezone }: Pick<User, "id" | "timezone">) => {
    const posts = new DrizzlePostRepository(db, userId);
    const analyses = new DrizzleAnalysisRepository(db, userId);
    const niche = new DrizzleNicheRepository(db, userId);
    const runs = new DrizzleCollectorRunRepository(db, clock, userId);
    const tasks = new DrizzleTaskRepository(db, userId);
    const playbooks = new DrizzlePlaybookRepository(db, userId);
    const learning = new DrizzleLearningRepository(db, userId);
    const scheduler = new LazyTrackingScheduler(startQueue, userId);

    const rankPosts = new GradedRankPosts({
      posts,
      analyses,
      niche,
      grader: new PostGrader(llm),
      clock,
      config: { similarityThreshold: embedder.duplicateThreshold },
    });
    const generateSamples = new GenerateSamples({
      tasks,
      posts,
      analyses,
      niche,
      writer: new WriteSamples({ llm, reviewer: new JudgedSampleReviewer(judge, () => niche.getApproved()) }),
    });

    return {
      userId,
      repositories: { posts, snapshots, analyses, niche, runs, tasks, playbooks, learning },
      collectPosts: new CollectPosts({
        collectors,
        posts,
        snapshots,
        runs,
        niche,
        embedder,
        clock,
        ...(mindcase
          ? {
              // Plan the day's record limits at 75% of the budget. The rest is room for the paid reads that track posts you publish.
              limitPerPlatform: planQuotas({ budgetInr: env.MINDCASE_DAILY_BUDGET_INR * 0.75 }),
              dailyBudgetInr: env.MINDCASE_DAILY_BUDGET_INR,
              globalDailyBudgetInr: env.GLOBAL_DAILY_BUDGET_INR,
            }
          : {}),
      }),
      rankPosts,
      generateSamples,
      clock,
      buildDailyTask: new BuildDailyTask({
        tasks,
        runs,
        niche,
        playbooks,
        ranker: rankPosts,
        enricher: new ScraplingEnricher(redditHttp),
        llm,
        rng: createRng(Date.now()),
        clock,
        briefReviewer: new JudgedBriefReviewer(judge, () => niche.getApproved()),
        maxBriefAttempts: 3,
        samples: generateSamples,
        timezone,
      }),
      expandNiche: new ExpandNiche(llm),
      recordPostedLink: new RecordPostedLink({ tasks, posts, snapshots, reader, embedder, scheduler, clock }),
      skipTask: new SkipTask(tasks),
      trackPostMetrics: new TrackPostMetrics({ tasks, posts, snapshots, reader, clock }),
      updatePlaybook: new UpdatePlaybook({ learning, playbooks, llm, clock }),
      agentTools: new AgentTools({ posts, learning, playbooks, embedder, clock }),
    };
  };

  const cache = new Map<string, ReturnType<typeof buildFor>>();
  const forUser = (user: Pick<User, "id" | "timezone">): ReturnType<typeof buildFor> => {
    const key = `${user.id}:${user.timezone}`;
    const found = cache.get(key);
    if (found) return found;
    const built = buildFor(user);
    cache.set(key, built);
    return built;
  };

  return { handle, clock, users, signIn, apiTokens, forUser, close: () => handle.close() };
};

export type Services = ReturnType<typeof createServices>;
export type UserServices = ReturnType<Services["forUser"]>;
