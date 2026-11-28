import { CatchUpDaily, WeeklyPlaybook } from "@planner/application";
import {
  type JobQueue,
  TRACK_JOB,
  type Services,
  drainQueue,
  isTrackPayload,
  startBossClient,
} from "@planner/infrastructure";
import { createHandlers, type Log } from "./handlers";

export interface TickResult {
  readonly tracking: { completed: number; failed: number };
  readonly playbook: boolean;
  readonly daily: { ran: boolean; collected: string[]; failed: string[] };
}

export interface TickConfig {
  readonly timezone: string;
  readonly collectAtMinutes: number;
  readonly buildAtMinutes: number;
}

/** Local times the daily pipeline follows: collect from 05:00, build at 06:00. */
export const DEFAULT_TICK: Omit<TickConfig, "timezone"> = { collectAtMinutes: 5 * 60, buildAtMinutes: 6 * 60 };

/**
 * One pass of everything that is due. A scheduler calls this every few minutes, so it stands in for
 * the cron jobs and delayed jobs of the long-running worker. Each part is safe to repeat.
 */
export const createTick = (services: Services, databaseUrl: string, config: TickConfig, log: Log) => {
  const handlers = createHandlers(services, log);
  const catchUp = new CatchUpDaily({
    tasks: services.repositories.tasks,
    runs: services.repositories.runs,
    clock: services.clock,
    timezone: config.timezone,
    buildAtMinutes: config.buildAtMinutes,
    collectAtMinutes: config.collectAtMinutes,
    graceMinutes: 0,
    collect: (platform) => handlers.collect(platform),
    build: () => handlers.buildDailyTask(),
  });
  const weekly = new WeeklyPlaybook({
    playbooks: services.repositories.playbooks,
    update: services.updatePlaybook,
    clock: services.clock,
    timezone: config.timezone,
  });

  let queue: Promise<JobQueue> | null = null;
  const jobQueue = (): Promise<JobQueue> =>
    (queue ??= startBossClient(databaseUrl).then((boss) => ({
      fetch: async (name, options) => (await boss.fetch(name, options)).map((job) => ({ id: job.id, data: job.data })),
      complete: (name, id) => boss.complete(name, id),
      fail: (name, id, data) => boss.fail(name, id, data),
    })));

  return async (): Promise<TickResult> => {
    const tracking = await drainQueue(await jobQueue(), TRACK_JOB, async (job) => {
      if (!isTrackPayload(job.data)) throw new Error("Unreadable tracking job");
      await handlers.trackMetrics(job.data);
    });
    const playbook = await weekly.execute();
    const daily = await catchUp.execute();
    return { tracking, playbook, daily: { ran: daily.ran, collected: daily.collected, failed: daily.failed } };
  };
};
