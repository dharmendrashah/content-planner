import { cosine, type ArmStats, type Horizon, type Metrics, type NicheProfile, type OutcomeRow, type Platform, type Post, type Sample, type Task, type TaskStatus, type User, type UserStatus } from "@planner/domain";
import type { ApiToken, ApiTokenRepository } from "../api-tokens";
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
  LearningRepository,
  LlmClient,
  OwnPostReader,
  RecentOutcome,
  TrackingJob,
  TrackingScheduler,
  NewTask,
  NewUser,
  UserPatch,
  UserRepository,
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
  findSimilar(vector: readonly number[], model: string, limit: number, platform?: Platform): Promise<StoredPost[]> {
    const scored = [...this.items.values()]
      .filter((p) => p.embedding !== null && p.embeddingModel === model && (platform === undefined || p.platform === platform))
      .map((p) => ({ p, score: cosine(vector, p.embedding ?? []) }))
      .sort((a, b) => b.score - a.score);
    return Promise.resolve(scored.slice(0, limit).map((s) => s.p));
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
  find(postId: string): Promise<PostAnalysis | null> {
    return Promise.resolve(this.saved.find((a) => a.postId === postId) ?? null);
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
  /** What other users have spent in the last 24 hours, for the global budget. */
  otherUsersSpentInr = 0;
  constructor(private readonly healthy: Platform[] = []) {}
  record(run: CollectorRun): Promise<void> {
    this.runs.push(run);
    return Promise.resolve();
  }
  spentSince(since: Date): Promise<number> {
    return Promise.resolve(this.runs.filter((r) => r.finishedAt >= since).reduce((sum, r) => sum + (r.costInr ?? 0), 0));
  }
  async spentSinceAllUsers(since: Date): Promise<number> {
    return (await this.spentSince(since)) + this.otherUsersSpentInr;
  }
  healthyPlatforms(): Promise<Set<Platform>> {
    return Promise.resolve(new Set(this.healthy));
  }
  latest(): Promise<CollectorRun[]> {
    return Promise.resolve(this.runs);
  }
}

export class InMemoryTasks implements TaskRepository {
  readonly tasks: Task[] = [];
  constructor(private readonly stats: ArmStats[] = [], private readonly used: string[] = []) {}
  listByDate(date: string): Promise<Task[]> {
    return Promise.resolve(this.tasks.filter((t) => t.date === date));
  }
  insert(task: NewTask): Promise<Task> {
    if (this.tasks.some((t) => t.date === task.date && t.platform === task.platform)) {
      return Promise.reject(new Error(`A ${task.platform} task already exists for ${task.date}`));
    }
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
  readonly outcomes: { taskId: string; horizon: Horizon; lift: number }[] = [];
  findById(id: string): Promise<Task | null> {
    return Promise.resolve(this.tasks.find((t) => t.id === id) ?? null);
  }
  listRecent(limit: number): Promise<Task[]> {
    return Promise.resolve(this.tasks.slice(-limit).reverse());
  }
  private update(id: string, patch: Partial<Task>): void {
    const index = this.tasks.findIndex((t) => t.id === id);
    const existing = this.tasks[index];
    if (existing) this.tasks[index] = { ...existing, ...patch };
  }
  saveSamples(taskId: string, samples: readonly Sample[]): Promise<void> {
    const existing = this.tasks.find((t) => t.id === taskId);
    if (existing) this.update(taskId, { brief: { ...existing.brief, samples: [...samples] } });
    return Promise.resolve();
  }
  markPosted(taskId: string, publishedPostId: string): Promise<void> {
    this.update(taskId, { status: "posted", publishedPostId });
    return Promise.resolve();
  }
  markSkipped(taskId: string, reason: string): Promise<void> {
    this.update(taskId, { status: "skipped", skipReason: reason });
    return Promise.resolve();
  }
  setStatus(taskId: string, status: TaskStatus): Promise<void> {
    this.update(taskId, { status });
    return Promise.resolve();
  }
  saveOutcome(outcome: { taskId: string; horizon: Horizon; lift: number }): Promise<void> {
    this.outcomes.push(outcome);
    return Promise.resolve();
  }
}

export class InMemoryPlaybooks implements PlaybookRepository {
  readonly created: { content: string; range: string }[] = [];
  constructor(private playbook: Playbook | null = null) {}
  getActive(): Promise<Playbook | null> {
    return Promise.resolve(this.playbook);
  }
  listVersions() {
    return Promise.resolve(
      this.playbook ? [{ ...this.playbook, version: 1, active: true, createdAt: new Date(0), derivedFromRange: null }] : [],
    );
  }
  createActive(content: string, range: string): Promise<Playbook> {
    this.created.push({ content, range });
    this.playbook = { id: `pb-${this.created.length}`, content };
    return Promise.resolve(this.playbook);
  }
  activate(): Promise<void> {
    return Promise.resolve();
  }
}

export class InMemoryLearning implements LearningRepository {
  readonly learned: string[] = [];
  constructor(private readonly rows: OutcomeRow[] = []) {}
  outcomeRows(): Promise<OutcomeRow[]> {
    return Promise.resolve(this.rows);
  }
  recentOutcomes(): Promise<RecentOutcome[]> {
    return Promise.resolve([]);
  }
  markLearned(taskIds: readonly string[]): Promise<void> {
    this.learned.push(...taskIds);
    return Promise.resolve();
  }
}

export class FakeReader implements OwnPostReader {
  readonly calls: string[] = [];
  constructor(private result: Post | null | Error) {}
  set(result: Post | null | Error): void {
    this.result = result;
  }
  read(_platform: Platform, url: string): Promise<Post | null> {
    this.calls.push(url);
    return this.result instanceof Error ? Promise.reject(this.result) : Promise.resolve(this.result);
  }
}

export class FakeScheduler implements TrackingScheduler {
  readonly jobs: TrackingJob[] = [];
  schedule(job: TrackingJob): Promise<void> {
    this.jobs.push(job);
    return Promise.resolve();
  }
}

export class ScriptedCollector implements Collector {
  calls = 0;
  readonly limits: number[] = [];
  estimateCostInr?: (limit: number) => number;
  constructor(
    readonly platform: Platform,
    private readonly result: CollectedBatch | Error,
    /** Rupees per record, for collectors that cost money. */
    pricePerRecord?: number,
  ) {
    if (pricePerRecord !== undefined) this.estimateCostInr = (limit) => limit * pricePerRecord;
  }
  collect(plan?: { limit: number }): Promise<CollectedBatch> {
    this.calls++;
    if (plan) this.limits.push(plan.limit);
    if (this.result instanceof Error) return Promise.reject(this.result);
    return Promise.resolve(this.result);
  }
}

export class FakeEmbedder implements Embedder {
  readonly model = "fake-model";
  readonly dimensions = 2;
  readonly duplicateThreshold = 0.9;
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

export class InMemoryUsers implements UserRepository {
  private users: User[];
  constructor(seed: Partial<User>[] = []) {
    this.users = seed.map((u, i) => ({
      id: `user-${i + 1}`,
      email: `user${i + 1}@example.com`,
      name: null,
      role: "user",
      status: "active",
      timezone: "UTC",
      authentikId: null,
      createdAt: new Date(0),
      lastSeenAt: null,
      ...u,
    }));
  }
  all(): User[] {
    return this.users;
  }
  setStatus(id: string, status: UserStatus): void {
    this.users = this.users.map((u) => (u.id === id ? { ...u, status } : u));
  }
  findById(id: string): Promise<User | null> {
    return Promise.resolve(this.users.find((u) => u.id === id) ?? null);
  }
  findByAuthentikId(sub: string): Promise<User | null> {
    return Promise.resolve(this.users.find((u) => u.authentikId === sub) ?? null);
  }
  findByEmail(email: string): Promise<User | null> {
    return Promise.resolve(this.users.find((u) => u.email === email) ?? null);
  }
  create(user: NewUser): Promise<User> {
    const created: User = { ...user, id: `user-${this.users.length + 1}`, timezone: "UTC", createdAt: new Date(0), lastSeenAt: null };
    this.users.push(created);
    return Promise.resolve(created);
  }
  update(id: string, patch: UserPatch): Promise<User> {
    const current = this.users.find((u) => u.id === id);
    if (!current) return Promise.reject(new Error(`No user ${id}`));
    const next: User = { ...current, ...patch };
    this.users = this.users.map((u) => (u.id === id ? next : u));
    return Promise.resolve(next);
  }
  countActive(): Promise<number> {
    return Promise.resolve(this.users.filter((u) => u.status === "active").length);
  }
  list(): Promise<User[]> {
    return Promise.resolve([...this.users]);
  }
}

export class InMemoryApiTokens implements ApiTokenRepository {
  readonly rows: { id: string; userId: string; name: string; hash: string; prefix: string; createdAt: Date; lastUsedAt: Date | null; revoked: boolean }[] = [];
  private view(r: (typeof this.rows)[number]): ApiToken {
    return { id: r.id, name: r.name, prefix: r.prefix, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt };
  }
  create(input: { userId: string; name: string; hash: string; prefix: string }): Promise<ApiToken> {
    const row = { ...input, id: `tok-${this.rows.length + 1}`, createdAt: new Date(0), lastUsedAt: null, revoked: false };
    this.rows.push(row);
    return Promise.resolve(this.view(row));
  }
  findOwner(hash: string): Promise<{ tokenId: string; userId: string } | null> {
    const row = this.rows.find((r) => r.hash === hash && !r.revoked);
    return Promise.resolve(row ? { tokenId: row.id, userId: row.userId } : null);
  }
  markUsed(tokenId: string, at: Date): Promise<void> {
    const row = this.rows.find((r) => r.id === tokenId);
    if (row) row.lastUsedAt = at;
    return Promise.resolve();
  }
  listForUser(userId: string): Promise<ApiToken[]> {
    return Promise.resolve(this.rows.filter((r) => r.userId === userId && !r.revoked).map((r) => this.view(r)));
  }
  revoke(userId: string, tokenId: string): Promise<boolean> {
    const row = this.rows.find((r) => r.id === tokenId && r.userId === userId && !r.revoked);
    if (row) row.revoked = true;
    return Promise.resolve(row !== undefined);
  }
}
