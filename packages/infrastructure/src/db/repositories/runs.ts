import { desc } from "drizzle-orm";
import { type Platform, PlatformSchema } from "@planner/domain";
import type { Clock, CollectorRun, CollectorRunRepository } from "@planner/application";
import type { Database } from "../client";
import { collectorRuns } from "../schema";

const MAX_AGE_MS = 36 * 3_600_000;

export class DrizzleCollectorRunRepository implements CollectorRunRepository {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  async record(run: CollectorRun): Promise<void> {
    await this.db.insert(collectorRuns).values({
      platform: run.platform,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      status: run.status,
      itemCount: run.itemCount,
      invalidCount: run.invalidCount,
      error: run.error,
    });
  }

  async healthyPlatforms(): Promise<Set<Platform>> {
    const rows = await this.db
      .selectDistinctOn([collectorRuns.platform])
      .from(collectorRuns)
      .orderBy(collectorRuns.platform, desc(collectorRuns.finishedAt));
    const cutoff = this.clock.now().getTime() - MAX_AGE_MS;
    return new Set(
      rows
        .filter((r) => r.status === "ok" && r.itemCount > 0 && r.finishedAt.getTime() >= cutoff)
        .map((r) => PlatformSchema.parse(r.platform)),
    );
  }
}
