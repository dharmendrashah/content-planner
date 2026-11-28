import { and, desc, eq, gte, sql } from "drizzle-orm";
import { type Platform, PlatformSchema } from "@planner/domain";
import { COLLECTOR_STATUSES, type Clock, type CollectorRun, type CollectorRunRepository } from "@planner/application";
import { z } from "zod";
import type { Database } from "../client";
import { collectorRuns } from "../schema";

const CollectorStatusSchema = z.enum(COLLECTOR_STATUSES);
const MAX_AGE_MS = 36 * 3_600_000;

export class DrizzleCollectorRunRepository implements CollectorRunRepository {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly userId: string,
  ) {}

  async record(run: CollectorRun): Promise<void> {
    await this.db.insert(collectorRuns).values({
      userId: this.userId,
      platform: run.platform,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      status: run.status,
      itemCount: run.itemCount,
      invalidCount: run.invalidCount,
      error: run.error,
      costInr: (run.costInr ?? 0).toFixed(2),
    });
  }

  async spentSince(since: Date): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<string>`coalesce(sum(${collectorRuns.costInr}), 0)` })
      .from(collectorRuns)
      .where(and(eq(collectorRuns.userId, this.userId), gte(collectorRuns.finishedAt, since)));
    return Number(row?.total ?? 0);
  }

  async latest(): Promise<CollectorRun[]> {
    const rows = await this.db
      .selectDistinctOn([collectorRuns.platform])
      .from(collectorRuns)
      .where(eq(collectorRuns.userId, this.userId))
      .orderBy(collectorRuns.platform, desc(collectorRuns.finishedAt));
    return rows.map((r) => ({
      platform: PlatformSchema.parse(r.platform),
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      status: CollectorStatusSchema.parse(r.status),
      itemCount: r.itemCount,
      invalidCount: r.invalidCount,
      error: r.error,
      costInr: Number(r.costInr),
    }));
  }

  async spentSinceAllUsers(since: Date): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<string>`coalesce(sum(${collectorRuns.costInr}), 0)` })
      .from(collectorRuns)
      .where(gte(collectorRuns.finishedAt, since));
    return Number(row?.total ?? 0);
  }

  async healthyPlatforms(): Promise<Set<Platform>> {
    const rows = await this.db
      .selectDistinctOn([collectorRuns.platform])
      .from(collectorRuns)
      .where(eq(collectorRuns.userId, this.userId))
      .orderBy(collectorRuns.platform, desc(collectorRuns.finishedAt));
    const cutoff = this.clock.now().getTime() - MAX_AGE_MS;
    return new Set(
      rows
        .filter((r) => r.status === "ok" && r.itemCount > 0 && r.finishedAt.getTime() >= cutoff)
        .map((r) => PlatformSchema.parse(r.platform)),
    );
  }
}
