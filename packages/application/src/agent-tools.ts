import { type Platform, engagementScore, rankStage1 } from "@planner/domain";
import type { Clock, Embedder, LearningRepository, PlaybookRepository, PostRepository, StoredPost } from "./ports";

export interface PostSummary {
  readonly id: string;
  readonly platform: Platform;
  readonly url: string;
  readonly author: string;
  readonly text: string;
  readonly engagement: number;
}

const summarise = (post: StoredPost): PostSummary => ({
  id: post.id,
  platform: post.platform,
  url: post.url,
  author: post.authorHandle,
  text: post.text.slice(0, 280),
  engagement: Math.round(engagementScore(post.metrics)),
});

export class AgentTools {
  constructor(
    private readonly deps: {
      readonly posts: PostRepository;
      readonly learning: LearningRepository;
      readonly playbooks: PlaybookRepository;
      readonly embedder: Embedder;
      readonly clock: Clock;
    },
  ) {}

  async findSimilarPosts(input: { text: string; platform?: Platform; limit?: number }): Promise<PostSummary[]> {
    const [vector] = await this.deps.embedder.embed([input.text]);
    if (!vector) return [];
    const found = await this.deps.posts.findSimilar(vector, this.deps.embedder.model, Math.min(input.limit ?? 5, 20), input.platform);
    return found.map(summarise);
  }

  async getTrending(input: { platform: Platform; limit?: number }): Promise<PostSummary[]> {
    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - 7 * 86_400_000);
    const pool = (await this.deps.posts.listCollectedSince(since)).filter((p) => p.platform === input.platform);
    return rankStage1(pool, now, Math.min(input.limit ?? 5, 20)).map((r) => summarise(r.post));
  }

  async getOutcomes(input: { sinceDays?: number }) {
    const since = new Date(this.deps.clock.now().getTime() - (input.sinceDays ?? 60) * 86_400_000);
    return this.deps.learning.outcomeRows(since);
  }

  async getPlaybook(): Promise<string> {
    return (await this.deps.playbooks.getActive())?.content ?? "No playbook yet.";
  }
}
