import type { z } from "zod";
import type {
  ArmStats,
  Horizon,
  Metrics,
  NicheProfile,
  OutcomeRow,
  Platform,
  Post,
  PostFormat,
  Sample,
  StoredBrief,
  Task,
  TaskStatus,
  User,
  UserRole,
  UserStatus,
} from "@planner/domain";

export interface StoredPost extends Post {
  readonly id: string;
  readonly embedding: readonly number[] | null;
  readonly embeddingModel: string | null;
}

export interface Embedding {
  readonly model: string;
  readonly vector: readonly number[];
}

export interface PostRepository {
  upsert(post: Post, embedding: Embedding | null): Promise<StoredPost>;
  findById(id: string): Promise<StoredPost | null>;
  listCollectedSince(since: Date): Promise<StoredPost[]>;
  listRecentOwn(limit: number): Promise<StoredPost[]>;
  findSimilar(vector: readonly number[], model: string, limit: number, platform?: Platform): Promise<StoredPost[]>;
}

export interface SnapshotRepository {
  append(postId: string, capturedAt: Date, metrics: Metrics): Promise<void>;
}

export interface PostAnalysis {
  readonly postId: string;
  readonly hookType: string;
  readonly format: string;
  readonly topic: string;
  readonly mechanism?: string;
  readonly scores: Readonly<Record<string, number>>;
}

export interface AnalysisRepository {
  save(analysis: PostAnalysis): Promise<void>;
  find(postId: string): Promise<PostAnalysis | null>;
}

export interface NicheRepository {
  getApproved(): Promise<NicheProfile | null>;
  save(profile: NicheProfile, approved: boolean): Promise<void>;
}

export const COLLECTOR_STATUSES = ["ok", "needs_login", "rate_limited", "layout_changed", "failed", "budget_reached"] as const;
export type CollectorStatus = (typeof COLLECTOR_STATUSES)[number];

export interface CollectionPlan {
  readonly niche: NicheProfile;
  readonly limit: number;
}

export interface CollectedBatch {
  readonly status: CollectorStatus;
  readonly posts: Post[];
  readonly invalidCount: number;
  readonly error?: string;
  /** Estimated cost in rupees of what this collection fetched. Only paid collectors report it. */
  readonly costInr?: number;
}

export interface Collector {
  readonly platform: Platform;
  collect(plan: CollectionPlan): Promise<CollectedBatch>;
  /** What collecting up to `limit` posts would cost at most, in rupees. Free collectors leave this out. */
  estimateCostInr?(limit: number): number;
}

export interface CollectorRun {
  readonly platform: Platform;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly status: CollectorStatus;
  readonly itemCount: number;
  readonly invalidCount: number;
  readonly error: string | null;
  /** Estimated cost in rupees. Zero for free collectors. */
  readonly costInr?: number;
}

export interface CollectorRunRepository {
  record(run: CollectorRun): Promise<void>;
  /** Estimated rupees spent on collection by runs that finished at or after this time. */
  spentSince(since: Date): Promise<number>;
  /** The same, summed over every user. */
  spentSinceAllUsers(since: Date): Promise<number>;
  healthyPlatforms(): Promise<Set<Platform>>;
  latest(): Promise<CollectorRun[]>;
}

export interface NewTask {
  readonly date: string;
  readonly platform: Platform;
  readonly format: PostFormat;
  readonly sourcePostId: string;
  readonly brief: StoredBrief;
  readonly playbookId: string | null;
}

export interface TaskRepository {
  listByDate(date: string): Promise<Task[]>;
  insert(task: NewTask): Promise<Task>;
  usedSourcePostIds(): Promise<Set<string>>;
  armStats(): Promise<ArmStats[]>;
  findById(id: string): Promise<Task | null>;
  listRecent(limit: number): Promise<Task[]>;
  saveSamples(taskId: string, samples: readonly Sample[]): Promise<void>;
  markPosted(taskId: string, publishedPostId: string): Promise<void>;
  markSkipped(taskId: string, reason: string): Promise<void>;
  setStatus(taskId: string, status: TaskStatus): Promise<void>;
  saveOutcome(outcome: { taskId: string; horizon: Horizon; lift: number }): Promise<void>;
}

export interface RecentOutcome {
  readonly taskId: string;
  readonly date: string;
  readonly platform: Platform;
  readonly format: string;
  readonly horizon: Horizon;
  readonly lift: number;
}

export interface LearningRepository {
  outcomeRows(since: Date): Promise<OutcomeRow[]>;
  recentOutcomes(limit: number): Promise<RecentOutcome[]>;
  markLearned(taskIds: readonly string[]): Promise<void>;
}

export interface OwnPostReader {
  read(platform: Platform, url: string): Promise<Post | null>;
}

export interface TrackingJob {
  readonly taskId: string;
  readonly postId: string;
  readonly horizon: Horizon;
  readonly runAt: Date;
}

export interface TrackingScheduler {
  schedule(job: TrackingJob): Promise<void>;
}

export interface Playbook {
  readonly id: string;
  readonly content: string;
}

export interface PlaybookRepository {
  getActive(): Promise<Playbook | null>;
  listVersions(limit: number): Promise<(Playbook & { version: number; active: boolean; createdAt: Date; derivedFromRange: string | null })[]>;
  createActive(content: string, derivedFromRange: string): Promise<Playbook>;
  activate(id: string): Promise<void>;
}

export interface GenerateObjectOptions<T> {
  readonly schema: z.ZodType<T>;
  readonly system: string;
  readonly prompt: string;
}

export interface LlmClient {
  generateObject<T>(options: GenerateObjectOptions<T>): Promise<T>;
}

export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  /** Cosine similarity above which two posts count as near-duplicates. Scores are not comparable across models, so each embedder carries its own. */
  readonly duplicateThreshold: number;
  embed(texts: readonly string[]): Promise<number[][]>;
}

export interface Enrichment {
  readonly fullText: string;
  readonly topComments: readonly string[];
  readonly transcript: string | null;
}

export interface Enricher {
  enrich(post: StoredPost): Promise<Enrichment>;
}

export interface Clock {
  now(): Date;
}

export interface NewUser {
  readonly email: string;
  readonly name: string | null;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly authentikId: string;
}

export interface UserPatch {
  readonly authentikId?: string;
  readonly name?: string | null;
  readonly role?: UserRole;
  readonly status?: UserStatus;
  readonly lastSeenAt?: Date;
  readonly timezone?: string;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByAuthentikId(sub: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(user: NewUser): Promise<User>;
  update(id: string, patch: UserPatch): Promise<User>;
  countActive(): Promise<number>;
  list(): Promise<User[]>;
}
