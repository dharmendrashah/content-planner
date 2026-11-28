import { PLATFORMS, type Platform, localDate, localMinutes } from "@planner/domain";
import type { Clock, CollectorRunRepository, TaskRepository } from "./ports";

export interface CatchUpDeps {
  readonly tasks: TaskRepository;
  readonly runs: CollectorRunRepository;
  readonly clock: Clock;
  readonly timezone: string;
  readonly collect: (platform: Platform) => Promise<void>;
  readonly build: () => Promise<void>;
  /** Local time the daily build is scheduled for, in minutes after midnight. */
  readonly buildAtMinutes?: number;
  /** How long after that the scheduled jobs get to run before this steps in. */
  readonly graceMinutes?: number;
  /** Local time collecting may start, in minutes after midnight. Defaults to the moment the build is due. */
  readonly collectAtMinutes?: number;
  /** A platform whose last collection is older than this is collected again. */
  readonly staleHours?: number;
}

export interface CatchUpResult {
  readonly ran: boolean;
  readonly collected: Platform[];
  readonly failed: Platform[];
}

const NOTHING: CatchUpResult = { ran: false, collected: [], failed: [] };

/**
 * Cron drops a tick that fires while the machine is asleep. This makes up for it: once the build time
 * has passed and there are still no tasks for the local date, collect what is stale and build.
 */
export class CatchUpDaily {
  private running = false;

  constructor(private readonly deps: CatchUpDeps) {}

  async execute(): Promise<CatchUpResult> {
    if (this.running) return NOTHING;
    this.running = true;
    try {
      const { clock, timezone } = this.deps;
      const now = clock.now();
      const minutes = localMinutes(now, timezone);
      const buildDue = (this.deps.buildAtMinutes ?? 360) + (this.deps.graceMinutes ?? 20);
      const collectDue = Math.min(this.deps.collectAtMinutes ?? buildDue, buildDue);
      if (minutes < collectDue) return NOTHING;
      if ((await this.deps.tasks.listByDate(localDate(now, timezone))).length > 0) return NOTHING;

      const cutoff = now.getTime() - (this.deps.staleHours ?? 20) * 3_600_000;
      const latest = new Map((await this.deps.runs.latest()).map((r) => [r.platform, r.finishedAt.getTime()]));
      const stale = PLATFORMS.filter((p) => (latest.get(p) ?? 0) < cutoff);

      const collected: Platform[] = [];
      const failed: Platform[] = [];
      for (const platform of stale) {
        try {
          await this.deps.collect(platform);
          collected.push(platform);
        } catch {
          failed.push(platform);
        }
      }
      if (minutes < buildDue) return { ran: collected.length + failed.length > 0, collected, failed };
      await this.deps.build();
      return { ran: true, collected, failed };
    } finally {
      this.running = false;
    }
  }
}
