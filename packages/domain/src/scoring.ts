import type { Platform } from "./platform";
import type { Metrics, Post } from "./post";

export interface ScoringConfig {
  readonly weights: { readonly likes: number; readonly comments: number; readonly shares: number; readonly saves: number; readonly views: number };
  readonly followerBaselineRate: number;
  readonly minBaseline: number;
  readonly ageExponent: number;
  readonly minEngagement: number;
  readonly commentBait: { readonly ratio: number; readonly minComments: number; readonly penalty: number; readonly exempt: readonly Platform[] };
}

export const DEFAULT_SCORING: ScoringConfig = {
  weights: { likes: 1, comments: 3, shares: 5, saves: 4, views: 0.01 },
  followerBaselineRate: 0.02,
  minBaseline: 20,
  ageExponent: 0.5,
  minEngagement: 25,
  commentBait: { ratio: 1.2, minComments: 50, penalty: 0.5, exempt: ["reddit"] },
};

/** Many more comments than likes is how "comment X to get Y" posts look. Discussion platforms are exempt. */
export const looksLikeCommentBait = (post: Post, config: ScoringConfig = DEFAULT_SCORING): boolean => {
  const { ratio, minComments, exempt } = config.commentBait;
  if (exempt.includes(post.platform)) return false;
  const comments = post.metrics.comments ?? 0;
  const likes = post.metrics.likes ?? 0;
  return comments >= minComments && comments > likes * ratio;
};

export const median = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return upper;
  return ((sorted[mid - 1] ?? 0) + upper) / 2;
};

export const outlierRatio = (value: number, authorBaseline: number): number =>
  value / Math.max(authorBaseline, 1);

export const engagementScore = (metrics: Metrics, config: ScoringConfig = DEFAULT_SCORING): number => {
  const w = config.weights;
  return (
    (metrics.likes ?? 0) * w.likes +
    (metrics.comments ?? 0) * w.comments +
    (metrics.shares ?? 0) * w.shares +
    (metrics.saves ?? 0) * w.saves +
    (metrics.views ?? 0) * w.views
  );
};

export const ageAdjusted = (score: number, ageHours: number, config: ScoringConfig = DEFAULT_SCORING): number =>
  score / Math.pow(Math.max(ageHours, 0) / 24 + 1, config.ageExponent);

export const zScores = (values: readonly number[]): number[] => {
  if (values.length === 0) return [];
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  const sd = Math.sqrt(variance);
  if (sd === 0) return values.map(() => 0);
  return values.map((v) => (v - mean) / sd);
};

export interface RankedPost<P extends Post = Post> {
  readonly post: P;
  readonly ratio: number;
  readonly score: number;
}

export const tractionRatio = (post: Post, now: Date, config: ScoringConfig = DEFAULT_SCORING): number => {
  const ageHours = (now.getTime() - post.postedAt.getTime()) / 3_600_000;
  const signal = ageAdjusted(engagementScore(post.metrics, config), ageHours, config);
  const baseline = Math.max((post.authorFollowers ?? 0) * config.followerBaselineRate, config.minBaseline);
  const ratio = outlierRatio(signal, baseline);
  return looksLikeCommentBait(post, config) ? ratio * config.commentBait.penalty : ratio;
};

export const rankStage1 = <P extends Post>(
  posts: readonly P[],
  now: Date,
  topPerPlatform: number,
  config: ScoringConfig = DEFAULT_SCORING,
): RankedPost<P>[] => {
  const byPlatform = new Map<string, P[]>();
  for (const post of posts.filter((p) => engagementScore(p.metrics, config) >= config.minEngagement)) {
    const group = byPlatform.get(post.platform);
    if (group) group.push(post);
    else byPlatform.set(post.platform, [post]);
  }

  const ranked: RankedPost<P>[] = [];
  for (const group of byPlatform.values()) {
    const ratios = group.map((p) => tractionRatio(p, now, config));
    const z = zScores(ratios.map((r) => Math.log1p(r)));
    const scored = group.map((post, i) => ({ post, ratio: ratios[i] ?? 0, score: z[i] ?? 0 }));
    scored.sort((a, b) => b.score - a.score);
    ranked.push(...scored.slice(0, topPerPlatform));
  }
  return ranked;
};

/** Rank-based percentile in [0, 1] for each value. Ties share the average rank. A single value is 0.5. */
export const percentiles = (values: readonly number[]): number[] => {
  const n = values.length;
  if (n === 0) return [];
  if (n === 1) return [0.5];
  return values.map((v) => {
    const below = values.filter((x) => x < v).length;
    const equal = values.filter((x) => x === v).length;
    return (below + (equal - 1) / 2) / (n - 1);
  });
};
