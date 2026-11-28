import type { PgBoss } from "pg-boss";
import { HORIZONS, type Horizon } from "@planner/domain";
import type { TrackingJob, TrackingScheduler } from "@planner/application";

export const TRACK_JOB = "track-metrics";

export interface TrackPayload {
  readonly userId: string;
  readonly taskId: string;
  readonly postId: string;
  readonly horizon: Horizon;
}

export const isTrackPayload = (value: unknown): value is TrackPayload => {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["userId"] === "string" &&
    typeof v["taskId"] === "string" &&
    typeof v["postId"] === "string" &&
    typeof v["horizon"] === "string" &&
    (HORIZONS as readonly string[]).includes(v["horizon"])
  );
};

export class PgBossTrackingScheduler implements TrackingScheduler {
  constructor(
    private readonly boss: PgBoss,
    private readonly userId: string,
  ) {}

  async schedule(job: TrackingJob): Promise<void> {
    await this.boss.send(
      TRACK_JOB,
      { userId: this.userId, taskId: job.taskId, postId: job.postId, horizon: job.horizon },
      { startAfter: job.runAt, singletonKey: `${this.userId}:${job.postId}:${job.horizon}`, retryLimit: 5, retryDelay: 600, retryBackoff: true },
    );
  }
}

export class LazyTrackingScheduler implements TrackingScheduler {
  private scheduler: Promise<PgBossTrackingScheduler> | null = null;

  constructor(
    private readonly start: () => Promise<PgBoss>,
    private readonly userId: string,
  ) {}

  async schedule(job: TrackingJob): Promise<void> {
    this.scheduler ??= this.start().then((boss) => new PgBossTrackingScheduler(boss, this.userId));
    await (await this.scheduler).schedule(job);
  }
}
