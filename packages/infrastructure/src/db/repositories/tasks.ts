import { and, eq, inArray } from "drizzle-orm";
import {
  type ArmStats,
  BriefSchema,
  PLATFORMS,
  PLATFORM_FORMATS,
  PlatformSchema,
  PostFormatSchema,
  type Task,
  TaskStatusSchema,
} from "@planner/domain";
import type { NewTask, Playbook, PlaybookRepository, TaskRepository } from "@planner/application";
import type { Database } from "../client";
import { outcomes, playbooks, tasks } from "../schema";

type TaskRow = typeof tasks.$inferSelect;

const toTask = (row: TaskRow): Task => ({
  id: row.id,
  date: row.date,
  platform: PlatformSchema.parse(row.platform),
  format: PostFormatSchema.parse(row.format),
  sourcePostId: row.sourcePostId,
  brief: BriefSchema.parse(row.brief),
  status: TaskStatusSchema.parse(row.status),
  playbookId: row.playbookId,
  publishedPostId: row.publishedPostId,
  skipReason: row.skipReason,
});

const NEUTRAL_REWARD = 0.5;
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

export class DrizzleTaskRepository implements TaskRepository {
  constructor(private readonly db: Database) {}

  async findByDate(date: string): Promise<Task | null> {
    const [row] = await this.db.select().from(tasks).where(eq(tasks.date, date)).limit(1);
    return row ? toTask(row) : null;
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

export class DrizzlePlaybookRepository implements PlaybookRepository {
  constructor(private readonly db: Database) {}

  async getActive(): Promise<Playbook | null> {
    const [row] = await this.db.select().from(playbooks).where(eq(playbooks.active, true)).limit(1);
    return row ? { id: row.id, content: row.content } : null;
  }
}
