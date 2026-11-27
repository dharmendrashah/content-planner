import { and, asc, cosineDistance, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { type Metrics, MediaTypeSchema, type Platform, PlatformSchema, PostSourceSchema, type Post } from "@planner/domain";
import type {
  AnalysisRepository,
  Embedding,
  PostAnalysis,
  PostRepository,
  SnapshotRepository,
  StoredPost,
} from "@planner/application";
import type { Database } from "../client";
import { postAnalyses, postMetricSnapshots, posts } from "../schema";

type PostRow = typeof posts.$inferSelect;
type SnapshotRow = typeof postMetricSnapshots.$inferSelect;

export const metricsFromRow = (row: SnapshotRow): Metrics => ({
  ...(row.views === null ? {} : { views: row.views }),
  ...(row.likes === null ? {} : { likes: row.likes }),
  ...(row.comments === null ? {} : { comments: row.comments }),
  ...(row.shares === null ? {} : { shares: row.shares }),
  ...(row.saves === null ? {} : { saves: row.saves }),
  ...(row.reach === null ? {} : { reach: row.reach }),
});

const toStored = (row: PostRow, metrics: Metrics): StoredPost => ({
  id: row.id,
  source: PostSourceSchema.parse(row.source),
  platform: PlatformSchema.parse(row.platform),
  externalId: row.externalId,
  url: row.url,
  authorHandle: row.authorHandle,
  ...(row.authorFollowers === null ? {} : { authorFollowers: row.authorFollowers }),
  text: row.text,
  mediaType: MediaTypeSchema.parse(row.mediaType),
  postedAt: row.postedAt,
  metrics,
  embedding: row.embedding,
  embeddingModel: row.embeddingModel,
});

export class DrizzlePostRepository implements PostRepository {
  constructor(private readonly db: Database) {}

  async upsert(post: Post, embedding: Embedding | null): Promise<StoredPost> {
    const values = {
      source: post.source,
      platform: post.platform,
      externalId: post.externalId,
      url: post.url,
      authorHandle: post.authorHandle,
      authorFollowers: post.authorFollowers ?? null,
      text: post.text,
      mediaType: post.mediaType,
      postedAt: post.postedAt,
      embedding: embedding ? [...embedding.vector] : null,
      embeddingModel: embedding?.model ?? null,
    };
    const [row] = await this.db
      .insert(posts)
      .values(values)
      .onConflictDoUpdate({
        target: [posts.platform, posts.externalId],
        set: {
          url: values.url,
          text: values.text,
          authorFollowers: values.authorFollowers,
          embedding: sql`coalesce(excluded.embedding, ${posts.embedding})`,
          embeddingModel: sql`coalesce(excluded.embedding_model, ${posts.embeddingModel})`,
        },
      })
      .returning();
    if (!row) throw new Error("Upsert returned no row");
    return toStored(row, post.metrics);
  }

  async findById(id: string): Promise<StoredPost | null> {
    const [row] = await this.db.select().from(posts).where(eq(posts.id, id)).limit(1);
    if (!row) return null;
    const latest = await this.latestMetrics([row.id]);
    return toStored(row, latest.get(row.id) ?? {});
  }

  async listCollectedSince(since: Date): Promise<StoredPost[]> {
    const rows = await this.db
      .select()
      .from(posts)
      .where(and(eq(posts.source, "collected"), gte(posts.postedAt, since)));
    return this.withMetrics(rows);
  }

  async listRecentOwn(limit: number): Promise<StoredPost[]> {
    const rows = await this.db
      .select()
      .from(posts)
      .where(eq(posts.source, "own"))
      .orderBy(desc(posts.postedAt))
      .limit(limit);
    return this.withMetrics(rows);
  }

  async findSimilar(vector: readonly number[], model: string, limit: number, platform?: Platform): Promise<StoredPost[]> {
    const rows = await this.db
      .select()
      .from(posts)
      .where(
        and(
          isNotNull(posts.embedding),
          eq(posts.embeddingModel, model),
          ...(platform === undefined ? [] : [eq(posts.platform, platform)]),
        ),
      )
      .orderBy(asc(cosineDistance(posts.embedding, [...vector])))
      .limit(limit);
    return this.withMetrics(rows);
  }

  private async withMetrics(rows: PostRow[]): Promise<StoredPost[]> {
    const latest = await this.latestMetrics(rows.map((r) => r.id));
    return rows.map((row) => toStored(row, latest.get(row.id) ?? {}));
  }

  private async latestMetrics(ids: string[]): Promise<Map<string, Metrics>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([postMetricSnapshots.postId])
      .from(postMetricSnapshots)
      .where(inArray(postMetricSnapshots.postId, ids))
      .orderBy(postMetricSnapshots.postId, desc(postMetricSnapshots.capturedAt));
    return new Map(rows.map((r) => [r.postId, metricsFromRow(r)]));
  }
}

export class DrizzleSnapshotRepository implements SnapshotRepository {
  constructor(private readonly db: Database) {}

  async append(postId: string, capturedAt: Date, metrics: Metrics): Promise<void> {
    await this.db.insert(postMetricSnapshots).values({
      postId,
      capturedAt,
      views: metrics.views ?? null,
      likes: metrics.likes ?? null,
      comments: metrics.comments ?? null,
      shares: metrics.shares ?? null,
      saves: metrics.saves ?? null,
      reach: metrics.reach ?? null,
    });
  }
}

export class DrizzleAnalysisRepository implements AnalysisRepository {
  constructor(private readonly db: Database) {}

  async find(postId: string): Promise<PostAnalysis | null> {
    const [row] = await this.db.select().from(postAnalyses).where(eq(postAnalyses.postId, postId)).limit(1);
    if (!row) return null;
    const scores = Object.fromEntries(
      Object.entries(row.scores as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === "number"),
    );
    return { postId: row.postId, hookType: row.hookType, format: row.format, topic: row.topic, ...(row.mechanism === null ? {} : { mechanism: row.mechanism }), scores };
  }

  async save(analysis: PostAnalysis): Promise<void> {
    const values = {
      postId: analysis.postId,
      hookType: analysis.hookType,
      format: analysis.format,
      topic: analysis.topic,
      mechanism: analysis.mechanism ?? null,
      scores: analysis.scores,
    };
    await this.db
      .insert(postAnalyses)
      .values(values)
      .onConflictDoUpdate({
        target: postAnalyses.postId,
        set: { hookType: values.hookType, format: values.format, topic: values.topic, mechanism: values.mechanism, scores: values.scores },
      });
  }
}
