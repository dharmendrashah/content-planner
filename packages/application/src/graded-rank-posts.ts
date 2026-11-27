import { type Platform, engagementScore, isTooSimilar, percentiles, salesCtaCount, tractionRatio } from "@planner/domain";
import { NoApprovedNicheError } from "./collect-posts";
import type { AnalysisRepository, Clock, NicheRepository, PostRepository, StoredPost } from "./ports";
import type { PostGrade, PostGrader } from "./post-grader";
import type { Candidate } from "./rank-posts";

export interface GradedRankConfig {
  readonly windowDays: number;
  readonly minEngagement: number;
  readonly minTextChars: number;
  readonly minRelevance: number;
  readonly minRecreatable: number;
  readonly tractionWeight: number;
  readonly ctaPenalty: number;
  readonly finalistsPerPlatform: number;
  readonly similarityThreshold: number;
  readonly ownPostsToAvoid: number;
}

export const DEFAULT_GRADED_CONFIG: GradedRankConfig = {
  windowDays: 30,
  minEngagement: 3,
  minTextChars: 20,
  minRelevance: 6,
  minRecreatable: 5,
  tractionWeight: 0.15,
  ctaPenalty: 0.12,
  finalistsPerPlatform: 3,
  similarityThreshold: 0.9,
  ownPostsToAvoid: 20,
};

export interface GradedRankDeps {
  readonly posts: PostRepository;
  readonly analyses: AnalysisRepository;
  readonly niche: NicheRepository;
  readonly grader: PostGrader;
  readonly clock: Clock;
  readonly config?: Partial<GradedRankConfig>;
}

const eligible = (g: PostGrade, c: GradedRankConfig): boolean =>
  !g.bait && !g.selfPromo && !g.wrongAudience && g.relevance >= c.minRelevance && g.recreatable >= c.minRecreatable;

const content = (g: PostGrade): number => (0.4 * g.relevance + 0.3 * g.recreatable + 0.3 * g.quality) / 10;

/**
 * Grades every recent post once, drops the ones that are off-topic, bait, promotion or not remakeable,
 * then ranks what is left by content quality with traction as a smaller, graded signal.
 */
export class GradedRankPosts {
  constructor(private readonly deps: GradedRankDeps) {}

  async execute(platforms?: readonly Platform[]): Promise<Candidate[]> {
    const config: GradedRankConfig = { ...DEFAULT_GRADED_CONFIG, ...this.deps.config };
    const niche = await this.deps.niche.getApproved();
    if (!niche) throw new NoApprovedNicheError();

    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - config.windowDays * 86_400_000);
    const recent = (await this.deps.posts.listCollectedSince(since)).filter(
      (p) =>
        (platforms === undefined || platforms.includes(p.platform)) &&
        engagementScore(p.metrics) >= config.minEngagement &&
        p.text.trim().length >= config.minTextChars,
    );
    const ownVectors = (await this.deps.posts.listRecentOwn(config.ownPostsToAvoid)).flatMap((p) => (p.embedding ? [p.embedding] : []));

    const results: Candidate[] = [];
    for (const platform of [...new Set(recent.map((p) => p.platform))]) {
      const pool = recent.filter((p) => p.platform === platform);
      const grades = await this.deps.grader.grade(niche, pool);

      for (const post of pool) {
        const g = grades.get(post.id);
        if (!g) continue;
        await this.deps.analyses.save({
          postId: post.id,
          hookType: g.hookType,
          format: g.format,
          topic: g.topic,
          mechanism: g.mechanism,
          scores: { relevance: g.relevance, recreatable: g.recreatable, quality: g.quality },
        });
      }

      const graded = pool.flatMap((post) => {
        const grade = grades.get(post.id);
        return grade && eligible(grade, config) ? [{ post, grade }] : [];
      });
      const traction = percentiles(graded.map((c) => tractionRatio(c.post, now)));
      const scored: Candidate[] = graded
        .map((c, i) => ({ post: c.post, grade: c.grade, score: (1 - config.tractionWeight) * content(c.grade) + config.tractionWeight * (traction[i] ?? 0) - config.ctaPenalty * Math.min(2, salesCtaCount(c.post.text)) }))
        .sort((a, b) => b.score - a.score);

      results.push(...this.pick(scored, ownVectors, config));
    }
    return results;
  }

  private pick(scored: readonly Candidate[], ownVectors: readonly (readonly number[])[], config: GradedRankConfig): Candidate[] {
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
    return kept;
  }
}

export type { StoredPost };
