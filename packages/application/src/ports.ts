import type { z } from "zod";
import type {
  ArmStats,
  Brief,
  Metrics,
  NicheProfile,
  Platform,
  Post,
  PostFormat,
  Task,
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
}

export interface SnapshotRepository {
  append(postId: string, capturedAt: Date, metrics: Metrics): Promise<void>;
}

export interface PostAnalysis {
  readonly postId: string;
  readonly hookType: string;
  readonly format: string;
  readonly topic: string;
  readonly scores: Readonly<Record<string, number>>;
}

export interface AnalysisRepository {
  save(analysis: PostAnalysis): Promise<void>;
}

export interface NicheRepository {
  getApproved(): Promise<NicheProfile | null>;
  save(profile: NicheProfile, approved: boolean): Promise<void>;
}

export const COLLECTOR_STATUSES = ["ok", "needs_login", "rate_limited", "layout_changed", "failed"] as const;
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
}

export interface Collector {
  readonly platform: Platform;
  collect(plan: CollectionPlan): Promise<CollectedBatch>;
}

export interface CollectorRun {
  readonly platform: Platform;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly status: CollectorStatus;
  readonly itemCount: number;
  readonly invalidCount: number;
  readonly error: string | null;
}

export interface CollectorRunRepository {
  record(run: CollectorRun): Promise<void>;
  healthyPlatforms(): Promise<Set<Platform>>;
}

export interface NewTask {
  readonly date: string;
  readonly platform: Platform;
  readonly format: PostFormat;
  readonly sourcePostId: string;
  readonly brief: Brief;
  readonly playbookId: string | null;
}

export interface TaskRepository {
  findByDate(date: string): Promise<Task | null>;
  insert(task: NewTask): Promise<Task>;
  usedSourcePostIds(): Promise<Set<string>>;
  armStats(): Promise<ArmStats[]>;
}

export interface Playbook {
  readonly id: string;
  readonly content: string;
}

export interface PlaybookRepository {
  getActive(): Promise<Playbook | null>;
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
