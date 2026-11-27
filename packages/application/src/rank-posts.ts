import { z } from "zod";
import { type NicheProfile, type Platform, isTooSimilar, rankStage1 } from "@planner/domain";
import type { AnalysisRepository, Clock, LlmClient, NicheRepository, PostRepository, StoredPost } from "./ports";
import { NoApprovedNicheError } from "./collect-posts";
import { RANK_SYSTEM, rankPrompt } from "./prompts";
import type { PostGrade } from "./post-grader";
import type { FilterOutcome, RelevanceFilter } from "./relevance-filter";

export interface RankConfig {
  readonly windowDays: number;
  readonly stage1PerPlatform: number;
  readonly finalistsPerPlatform: number;
  readonly similarityThreshold: number;
  readonly ownPostsToAvoid: number;
  readonly llmWeight: number;
}

export const DEFAULT_RANK_CONFIG: RankConfig = {
  windowDays: 14,
  stage1PerPlatform: 15,
  finalistsPerPlatform: 3,
  similarityThreshold: 0.9,
  ownPostsToAvoid: 20,
  llmWeight: 0.6,
};

const Score = z.number().min(0).max(10);
const StageTwoSchema = z.object({
  posts: z.array(
    z.object({
      id: z.string(),
      nicheFit: Score,
      hookStrength: Score,
      recreatability: Score,
      freshness: Score,
      hookType: z.string(),
      format: z.string(),
      topic: z.string(),
    }),
  ),
});

export interface Candidate {
  readonly post: StoredPost;
  readonly score: number;
  readonly grade?: PostGrade;
}

export interface RankDeps {
  readonly posts: PostRepository;
  readonly analyses: AnalysisRepository;
  readonly niche: NicheRepository;
  readonly llm: LlmClient;
  readonly clock: Clock;
  readonly config?: RankConfig;
  readonly relevance?: RelevanceFilter;
  readonly onFiltered?: (platform: Platform, outcome: FilterOutcome) => void;
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

export class RankPosts {
  constructor(private readonly deps: RankDeps) {}

  async execute(platforms?: readonly Platform[]): Promise<Candidate[]> {
    const config = this.deps.config ?? DEFAULT_RANK_CONFIG;
    const niche = await this.deps.niche.getApproved();
    if (!niche) throw new NoApprovedNicheError();

    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - config.windowDays * 86_400_000);
    let pool = (await this.deps.posts.listCollectedSince(since)).filter(
      (p) => platforms === undefined || platforms.includes(p.platform),
    );
    if (this.deps.relevance) pool = await this.screen(niche, pool);
    const own = await this.deps.posts.listRecentOwn(config.ownPostsToAvoid);
    const ownVectors = own.flatMap((p) => (p.embedding ? [p.embedding] : []));

    const stageOne = rankStage1(pool, now, config.stage1PerPlatform);
    const platformsPresent = [...new Set(stageOne.map((r) => r.post.platform))];
    const results: Candidate[] = [];

    for (const platform of platformsPresent) {
      const group = stageOne.filter((r) => r.post.platform === platform);
      const response = await this.deps.llm.generateObject({
        schema: StageTwoSchema,
        system: RANK_SYSTEM,
        prompt: rankPrompt(
          niche,
          group.map((g) => g.post),
        ),
      });
      const byId = new Map(response.posts.map((p) => [p.id, p]));

      const scored: Candidate[] = [];
      for (const { post, score } of group) {
        const judged = byId.get(post.id);
        if (!judged) continue;
        await this.deps.analyses.save({
          postId: post.id,
          hookType: judged.hookType,
          format: judged.format,
          topic: judged.topic,
          scores: {
            nicheFit: judged.nicheFit,
            hookStrength: judged.hookStrength,
            recreatability: judged.recreatability,
            freshness: judged.freshness,
          },
        });
        const llmScore =
          (judged.nicheFit * 0.35 + judged.hookStrength * 0.25 + judged.recreatability * 0.25 + judged.freshness * 0.15) /
          10;
        scored.push({ post, score: config.llmWeight * llmScore + (1 - config.llmWeight) * sigmoid(score) });
      }
      scored.sort((a, b) => b.score - a.score);

      const kept: Candidate[] = [];
      const keptVectors: (readonly number[])[] = [];
      for (const candidate of scored) {
        if (kept.some((k) => k.post.authorHandle === candidate.post.authorHandle)) continue;
        const vector = candidate.post.embedding;
        if (vector) {
          if (isTooSimilar(vector, ownVectors, config.similarityThreshold)) continue;
          if (isTooSimilar(vector, keptVectors, config.similarityThreshold)) continue;
          keptVectors.push(vector);
        }
        kept.push(candidate);
        if (kept.length >= config.finalistsPerPlatform) break;
      }
      results.push(...kept);
    }
    return results;
  }

  private async screen(niche: NicheProfile, pool: StoredPost[]): Promise<StoredPost[]> {
    const filter = this.deps.relevance;
    if (!filter) return pool;
    const platforms = [...new Set(pool.map((p) => p.platform))];
    const outcomes = await Promise.all(
      platforms.map(async (platform) => ({ platform, outcome: await filter.filter(niche, pool.filter((p) => p.platform === platform)) })),
    );
    for (const { platform, outcome } of outcomes) this.deps.onFiltered?.(platform, outcome);
    return outcomes.flatMap((o) => o.outcome.kept);
  }
}
