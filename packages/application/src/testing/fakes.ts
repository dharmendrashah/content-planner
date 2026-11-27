import type { ArmStats, Metrics, NicheProfile, Platform, Post, Task } from "@planner/domain";
import type {
  AnalysisRepository,
  Clock,
  CollectedBatch,
  Collector,
  CollectorRun,
  CollectorRunRepository,
  Embedder,
  Embedding,
  Enricher,
  Enrichment,
  GenerateObjectOptions,
  LlmClient,
  NewTask,
  NicheRepository,
  PostAnalysis,
  PostRepository,
  Playbook,
  PlaybookRepository,
  SnapshotRepository,
  StoredPost,
  TaskRepository,
} from "../ports";

export class FixedClock implements Clock {
  constructor(private current: Date) {}
  now(): Date {
    return this.current;
  }
}

export class InMemoryPosts implements PostRepository {
  readonly items = new Map<string, StoredPost>();
  private seq = 0;

  upsert(post: Post, embedding: Embedding | null): Promise<StoredPost> {
    const key = `${post.platform}:${post.externalId}`;
    const existing = [...this.items.values()].find((p) => `${p.platform}:${p.externalId}` === key);
    const id = existing?.id ?? `post-${++this.seq}`;
    const stored: StoredPost = {
      ...post,
      id,
      embedding: embedding?.vector ?? null,
      embeddingModel: embedding?.model ?? null,
    };
    this.items.set(id, stored);
    return Promise.resolve(stored);
  }
  findById(id: string): Promise<StoredPost | null> {
    return Promise.resolve(this.items.get(id) ?? null);
  }
  listCollectedSince(since: Date): Promise<StoredPost[]> {
    return Promise.resolve(
      [...this.items.values()].filter((p) => p.source === "collected" && p.postedAt >= since),
    );
  }
  listRecentOwn(limit: number): Promise<StoredPost[]> {
    return Promise.resolve([...this.items.values()].filter((p) => p.source === "own").slice(0, limit));
  }
}

export class InMemorySnapshots implements SnapshotRepository {
  readonly rows: { postId: string; capturedAt: Date; metrics: Metrics }[] = [];
  append(postId: string, capturedAt: Date, metrics: Metrics): Promise<void> {
    this.rows.push({ postId, capturedAt, metrics });
    return Promise.resolve();
  }
}

export class InMemoryAnalyses implements AnalysisRepository {
  readonly saved: PostAnalysis[] = [];
  save(analysis: PostAnalysis): Promise<void> {
    this.saved.push(analysis);
    return Promise.resolve();
  }
}

export class InMemoryNiche implements NicheRepository {
  constructor(public approved: NicheProfile | null = null) {}
  getApproved(): Promise<NicheProfile | null> {
    return Promise.resolve(this.approved);
  }
  save(profile: NicheProfile, approved: boolean): Promise<void> {
    if (approved) this.approved = profile;
    return Promise.resolve();
  }
}

export class InMemoryRuns implements CollectorRunRepository {
  readonly runs: CollectorRun[] = [];
  constructor(private readonly healthy: Platform[] = []) {}
  record(run: CollectorRun): Promise<void> {
    this.runs.push(run);
    return Promise.resolve();
  }
  healthyPlatforms(): Promise<Set<Platform>> {
    return Promise.resolve(new Set(this.healthy));
  }
}

export class InMemoryTasks implements TaskRepository {
  readonly tasks: Task[] = [];
  constructor(private readonly stats: ArmStats[] = [], private readonly used: string[] = []) {}
  findByDate(date: string): Promise<Task | null> {
    return Promise.resolve(this.tasks.find((t) => t.date === date) ?? null);
  }
  insert(task: NewTask): Promise<Task> {
    const created: Task = {
      id: `task-${this.tasks.length + 1}`,
      ...task,
      status: "pending",
      publishedPostId: null,
      skipReason: null,
    };
    this.tasks.push(created);
    return Promise.resolve(created);
  }
  usedSourcePostIds(): Promise<Set<string>> {
    return Promise.resolve(new Set([...this.used, ...this.tasks.map((t) => t.sourcePostId)]));
  }
  armStats(): Promise<ArmStats[]> {
    return Promise.resolve(this.stats);
  }
}

export class InMemoryPlaybooks implements PlaybookRepository {
  constructor(private readonly playbook: Playbook | null = null) {}
  getActive(): Promise<Playbook | null> {
    return Promise.resolve(this.playbook);
  }
}

export class ScriptedCollector implements Collector {
  calls = 0;
  constructor(
    readonly platform: Platform,
    private readonly result: CollectedBatch | Error,
  ) {}
  collect(): Promise<CollectedBatch> {
    this.calls++;
    if (this.result instanceof Error) return Promise.reject(this.result);
    return Promise.resolve(this.result);
  }
}

export class FakeEmbedder implements Embedder {
  readonly model = "fake-model";
  readonly dimensions = 2;
  calls: string[][] = [];
  embed(texts: readonly string[]): Promise<number[][]> {
    this.calls.push([...texts]);
    return Promise.resolve(texts.map((t) => [t.length % 7, 1]));
  }
}

export class ScriptedLlm implements LlmClient {
  readonly prompts: string[] = [];
  constructor(private readonly responses: unknown[]) {}
  generateObject<T>(options: GenerateObjectOptions<T>): Promise<T> {
    this.prompts.push(options.prompt);
    const next = this.responses.shift();
    if (next === undefined) return Promise.reject(new Error("ScriptedLlm ran out of responses"));
    return Promise.resolve(options.schema.parse(next));
  }
}

export class FakeEnricher implements Enricher {
  constructor(private readonly result: Enrichment | Error) {}
  enrich(): Promise<Enrichment> {
    if (this.result instanceof Error) return Promise.reject(this.result);
    return Promise.resolve(this.result);
  }
}

export const makePost = (overrides: Partial<Post> = {}): Post => ({
  platform: "reddit",
  source: "collected",
  externalId: "p1",
  url: "https://example.com/p1",
  authorHandle: "someone",
  authorFollowers: 1000,
  text: "A post about shipping fast",
  mediaType: "text",
  postedAt: new Date("2026-11-26T12:00:00Z"),
  metrics: { likes: 100, comments: 10 },
  ...overrides,
});

export const niche: NicheProfile = {
  description: "AI tooling for solo founders",
  keywords: ["ai agents"],
  hashtags: ["buildinpublic"],
  subreddits: ["SaaS"],
  seedAccounts: [],
  audience: "solo founders",
  voiceNotes: "plain and direct",
};
