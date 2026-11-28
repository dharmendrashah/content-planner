import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

export const EMBEDDING_DIMENSIONS = 384;

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  /** The `sub` of the Authentik account. Empty until the person first signs in (the owner is created ahead of that). */
  authentikId: text("authentik_id").unique(),
  email: text("email").notNull().unique(),
  name: text("name"),
  role: text("role").notNull().default("user"),
  status: text("status").notNull().default("active"),
  timezone: text("timezone").notNull().default("UTC"),
  createdAt: createdAt(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
});

const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const nicheProfiles = pgTable(
  "niche_profiles",
  {
  id: id(),
  userId: userId(),
  version: integer("version").notNull(),
  profile: jsonb("profile").notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: createdAt(),
  },
  (t) => [index("niche_profiles_user_idx").on(t.userId, t.version)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    platform: text("platform").notNull(),
    handle: text("handle").notNull(),
    kind: text("kind").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("accounts_platform_handle_idx").on(t.platform, t.handle)],
);

export const posts = pgTable(
  "posts",
  {
    id: id(),
    source: text("source").notNull(),
    platform: text("platform").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    authorHandle: text("author_handle").notNull(),
    authorFollowers: integer("author_followers"),
    text: text("text").notNull(),
    mediaType: text("media_type").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingModel: text("embedding_model"),
  },
  (t) => [
    uniqueIndex("posts_platform_external_idx").on(t.platform, t.externalId),
    index("posts_posted_at_idx").on(t.postedAt),
    index("posts_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

/** Which posts are in a person's pool. The posts themselves are shared, so one corpus serves everyone. */
export const userPosts = pgTable(
  "user_posts",
  {
    userId: userId(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    /** collected: found by this person's niche collection. own: posted by this person. */
    kind: text("kind").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.postId] }), index("user_posts_user_kind_idx").on(t.userId, t.kind)],
);

export const postMetricSnapshots = pgTable(
  "post_metric_snapshots",
  {
    id: id(),
    postId: uuid("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
    views: integer("views"),
    likes: integer("likes"),
    comments: integer("comments"),
    shares: integer("shares"),
    saves: integer("saves"),
    reach: integer("reach"),
  },
  (t) => [index("snapshots_post_time_idx").on(t.postId, t.capturedAt)],
);

export const postAnalyses = pgTable(
  "post_analyses",
  {
    userId: userId(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    hookType: text("hook_type").notNull(),
    format: text("format").notNull(),
    topic: text("topic").notNull(),
    mechanism: text("mechanism"),
    scores: jsonb("scores").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.postId] })],
);

export const playbooks = pgTable("playbooks", {
  id: id(),
  userId: userId(),
  version: integer("version").notNull(),
  content: text("content").notNull(),
  derivedFromRange: text("derived_from_range"),
  active: boolean("active").notNull().default(false),
  createdAt: createdAt(),
});

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    userId: userId(),
    date: text("date").notNull(),
    platform: text("platform").notNull(),
    format: text("format").notNull(),
    sourcePostId: uuid("source_post_id").notNull().references(() => posts.id),
    brief: jsonb("brief").notNull(),
    status: text("status").notNull().default("pending"),
    playbookId: uuid("playbook_id").references(() => playbooks.id),
    publishedPostId: uuid("published_post_id").references(() => posts.id),
    skipReason: text("skip_reason"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tasks_user_date_platform_idx").on(t.userId, t.date, t.platform)],
);

export const collectorRuns = pgTable(
  "collector_runs",
  {
    id: id(),
    userId: userId(),
    platform: text("platform").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    status: text("status").notNull(),
    itemCount: integer("item_count").notNull(),
    invalidCount: integer("invalid_count").notNull(),
    error: text("error"),
    costInr: numeric("cost_inr", { precision: 10, scale: 2 }).notNull().default("0"),
  },
  (t) => [index("collector_runs_user_platform_time_idx").on(t.userId, t.platform, t.finishedAt)],
);

export const outcomes = pgTable(
  "task_outcomes",
  {
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    horizon: text("horizon").notNull(),
    lift: doublePrecision("lift").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.horizon] })],
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    /** SHA-256 of the token. The token itself is shown once and never stored. */
    tokenHash: text("token_hash").notNull(),
    prefix: text("prefix").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)],
);
