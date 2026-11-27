import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  type ArmStats,
  HORIZONS,
  type Horizon,
  type OutcomeRow,
  StoredBriefSchema,
  type Sample,
  PLATFORMS,
  PLATFORM_FORMATS,
  PlatformSchema,
  PostFormatSchema,
  type Task,
  type TaskStatus,
  TaskStatusSchema,
} from "@planner/domain";
import type { LearningRepository, NewTask, Playbook, PlaybookRepository, RecentOutcome, TaskRepository } from "@planner/application";
import { z } from "zod";
import type { Database } from "../client";
import { outcomes, playbooks, postAnalyses, tasks } from "../schema";

type TaskRow = typeof tasks.$inferSelect;

const toTask = (row: TaskRow): Task => ({
  id: row.id,
  date: row.date,
  platform: PlatformSchema.parse(row.platform),
  format: PostFormatSchema.parse(row.format),
  sourcePostId: row.sourcePostId,
  brief: StoredBriefSchema.parse(row.brief),
  status: TaskStatusSchema.parse(row.status),
  playbookId: row.playbookId,
  publishedPostId: row.publishedPostId,
  skipReason: row.skipReason,
});

const HorizonSchema = z.enum(HORIZONS);
const NEUTRAL_REWARD = 0.5;
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

export class DrizzleTaskRepository implements TaskRepository {
  constructor(private readonly db: Database) {}

  async listByDate(date: string): Promise<Task[]> {
    const rows = await this.db.select().from(tasks).where(eq(tasks.date, date)).orderBy(tasks.platform);
    return rows.map(toTask);
  }

  async insert(task: NewTask): Promise<Task> {
    const [row] = await this.db
      .insert(tasks)
      .values({
        date: task.date,
        platform: task.platform,
        format: task.format,
        sourcePostId: task.sourcePostId,
        brief: task.brief,
        playbookId: task.playbookId,
      })
      .returning();
    if (!row) throw new Error("Insert returned no row");
    return toTask(row);
  }

  async usedSourcePostIds(): Promise<Set<string>> {
    const rows = await this.db.select({ id: tasks.sourcePostId }).from(tasks);
    return new Set(rows.map((r) => r.id));
  }

  async findById(id: string): Promise<Task | null> {
    const [row] = await this.db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    return row ? toTask(row) : null;
  }

  async listRecent(limit: number): Promise<Task[]> {
    const rows = await this.db.select().from(tasks).orderBy(desc(tasks.date)).limit(limit);
    return rows.map(toTask);
  }

  async saveSamples(taskId: string, samples: readonly Sample[]): Promise<void> {
    await this.db
      .update(tasks)
      .set({ brief: sql`${tasks.brief} || ${JSON.stringify({ samples })}::jsonb` })
      .where(eq(tasks.id, taskId));
  }

  async markPosted(taskId: string, publishedPostId: string): Promise<void> {
    await this.db.update(tasks).set({ status: "posted", publishedPostId }).where(eq(tasks.id, taskId));
  }

  async markSkipped(taskId: string, reason: string): Promise<void> {
    await this.db.update(tasks).set({ status: "skipped", skipReason: reason }).where(eq(tasks.id, taskId));
  }

  async setStatus(taskId: string, status: TaskStatus): Promise<void> {
    await this.db.update(tasks).set({ status }).where(eq(tasks.id, taskId));
  }

  async saveOutcome(outcome: { taskId: string; horizon: Horizon; lift: number }): Promise<void> {
    await this.db
      .insert(outcomes)
      .values(outcome)
      .onConflictDoUpdate({ target: [outcomes.taskId, outcomes.horizon], set: { lift: outcome.lift, computedAt: new Date() } });
  }

  async armStats(): Promise<ArmStats[]> {
    const rows = await this.db
      .select({ platform: tasks.platform, format: tasks.format, lift: outcomes.lift })
      .from(tasks)
      .leftJoin(outcomes, and(eq(outcomes.taskId, tasks.id), eq(outcomes.horizon, "72h")))
      .where(inArray(tasks.status, ["posted", "measured", "learned"]));

    const totals = new Map<string, { pulls: number; reward: number }>();
    for (const row of rows) {
      const key = `${row.platform}:${row.format}`;
      const entry = totals.get(key) ?? { pulls: 0, reward: 0 };
      entry.pulls += 1;
      entry.reward += row.lift === null ? NEUTRAL_REWARD : sigmoid(row.lift);
      totals.set(key, entry);
    }

    return PLATFORMS.flatMap((platform) =>
      PLATFORM_FORMATS[platform].map((format) => {
        const entry = totals.get(`${platform}:${format}`);
        return { arm: { platform, format }, pulls: entry?.pulls ?? 0, totalReward: entry?.reward ?? 0 };
      }),
    );
  }
}

export class DrizzleLearningRepository implements LearningRepository {
  constructor(private readonly db: Database) {}

  async outcomeRows(since: Date): Promise<OutcomeRow[]> {
    const rows = await this.db
      .select({
        taskId: tasks.id,
        platform: tasks.platform,
        format: tasks.format,
        hookType: postAnalyses.hookType,
        topic: postAnalyses.topic,
        lift: outcomes.lift,
      })
      .from(tasks)
      .innerJoin(outcomes, and(eq(outcomes.taskId, tasks.id), eq(outcomes.horizon, "72h")))
      .leftJoin(postAnalyses, eq(postAnalyses.postId, tasks.sourcePostId))
      .where(and(isNotNull(outcomes.lift), sql`${tasks.createdAt} >= ${since}`));
    return rows.map((r) => ({
      taskId: r.taskId,
      platform: PlatformSchema.parse(r.platform),
      format: r.format,
      hookType: r.hookType ?? "unknown",
      topic: r.topic ?? "unknown",
      lift: r.lift,
    }));
  }

  async recentOutcomes(limit: number): Promise<RecentOutcome[]> {
    const rows = await this.db
      .select({ taskId: tasks.id, date: tasks.date, platform: tasks.platform, format: tasks.format, horizon: outcomes.horizon, lift: outcomes.lift })
      .from(outcomes)
      .innerJoin(tasks, eq(tasks.id, outcomes.taskId))
      .orderBy(desc(tasks.date), desc(outcomes.computedAt))
      .limit(limit);
    return rows.map((r) => ({
      taskId: r.taskId,
      date: r.date,
      platform: PlatformSchema.parse(r.platform),
      format: r.format,
      horizon: HorizonSchema.parse(r.horizon),
      lift: r.lift,
    }));
  }

  async markLearned(taskIds: readonly string[]): Promise<void> {
    if (taskIds.length === 0) return;
    await this.db
      .update(tasks)
      .set({ status: "learned" })
      .where(and(inArray(tasks.id, [...taskIds]), eq(tasks.status, "measured")));
  }
}

export class DrizzlePlaybookRepository implements PlaybookRepository {
  constructor(private readonly db: Database) {}

  async getActive(): Promise<Playbook | null> {
    const [row] = await this.db.select().from(playbooks).where(eq(playbooks.active, true)).limit(1);
    return row ? { id: row.id, content: row.content } : null;
  }

  async listVersions(limit: number) {
    const rows = await this.db.select().from(playbooks).orderBy(desc(playbooks.version)).limit(limit);
    return rows.map((r) => ({
      id: r.id,
      content: r.content,
      version: r.version,
      active: r.active,
      createdAt: r.createdAt,
      derivedFromRange: r.derivedFromRange,
    }));
  }

  async createActive(content: string, derivedFromRange: string): Promise<Playbook> {
    return this.db.transaction(async (tx) => {
      await tx.update(playbooks).set({ active: false });
      const [row] = await tx
        .insert(playbooks)
        .values({
          version: sql`(SELECT coalesce(max(version), 0) + 1 FROM playbooks)`,
          content,
          derivedFromRange,
          active: true,
        })
        .returning();
      if (!row) throw new Error("Insert returned no row");
      return { id: row.id, content: row.content };
    });
  }

  async activate(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.update(playbooks).set({ active: false });
      await tx.update(playbooks).set({ active: true }).where(eq(playbooks.id, id));
    });
  }
}
