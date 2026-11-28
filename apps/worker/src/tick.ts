import { CatchUpDaily, WeeklyPlaybook } from "@planner/application";
import type { User } from "@planner/domain";
import {
  type JobQueue,
  TRACK_JOB,
  type Services,
  drainQueue,
  isTrackPayload,
  startBossClient,
} from "@planner/infrastructure";
import { createHandlers, type Log } from "./handlers";
import { forEachWithinDeadline } from "./pool";

export interface UserTickResult {
  readonly email: string;
  readonly playbook: boolean;
  readonly daily: { ran: boolean; collected: string[]; failed: string[] };
}

export interface TickResult {
  readonly tracking: { completed: number; failed: number };
  readonly users: UserTickResult[];
  /** People whose turn did not come before the time ran out. They are first in line next pass. */
  readonly skipped: number;
}

export interface TickConfig {
  readonly collectAtMinutes: number;
  readonly buildAtMinutes: number;
  /** How many people's days are worked on at the same time. */
  readonly concurrency: number;
  /** After this long, no new person is started. */
  readonly budgetMs: number;
}

/** Local times the daily pipeline follows: collect from 05:00, build at 06:00. */
export const DEFAULT_TICK: TickConfig = { collectAtMinutes: 5 * 60, buildAtMinutes: 6 * 60, concurrency: 3, budgetMs: 40 * 60_000 };

/**
 * One pass of everything that is due, for everyone. A scheduler calls this every few minutes. Each part is safe to
 * repeat, and a person whose day is already done costs one query.
 */
export const createTick = (services: Services, databaseUrl: string, config: TickConfig, log: Log) => {
  let queue: Promise<JobQueue> | null = null;
  const jobQueue = (): Promise<JobQueue> =>
    (queue ??= startBossClient(databaseUrl).then((boss) => ({
      fetch: async (name, options) => (await boss.fetch(name, options)).map((job) => ({ id: job.id, data: job.data })),
      complete: async (name, id) => {
        await boss.complete(name, id);
      },
      fail: async (name, id, data) => {
        await boss.fail(name, id, data);
      },
    })));

  const dayFor = async (user: User): Promise<UserTickResult | null> => {
    const mine = services.forUser(user);
    // Collecting costs money, so someone who has not said what they post about yet is left alone.
    if (!(await mine.repositories.niche.getApproved())) return null;
    const handlers = createHandlers(mine, (message, extra) => {
      log(`${user.email}: ${message}`, extra);
    });
    const playbook = await new WeeklyPlaybook({
      playbooks: mine.repositories.playbooks,
      update: mine.updatePlaybook,
      clock: services.clock,
      timezone: user.timezone,
    }).execute();
    const daily = await new CatchUpDaily({
      tasks: mine.repositories.tasks,
      runs: mine.repositories.runs,
      clock: services.clock,
      timezone: user.timezone,
      buildAtMinutes: config.buildAtMinutes,
      collectAtMinutes: config.collectAtMinutes,
      graceMinutes: 0,
      collect: (platform) => handlers.collect(platform),
      build: () => handlers.buildDailyTask(),
    }).execute();
    return { email: user.email, playbook, daily: { ran: daily.ran, collected: daily.collected, failed: daily.failed } };
  };

  let running = false;
  return async (): Promise<TickResult> => {
    if (running) return { tracking: { completed: 0, failed: 0 }, users: [], skipped: 0 };
    running = true;
    try {
      const started = Date.now();
      const tracking = await drainQueue(await jobQueue(), TRACK_JOB, async (job) => {
        if (!isTrackPayload(job.data)) throw new Error("Unreadable tracking job");
        const owner = await services.users.findById(job.data.userId);
        if (!owner) throw new Error(`Tracking job for a user that no longer exists: ${job.data.userId}`);
        await createHandlers(services.forUser(owner), log).trackMetrics(job.data);
      });

      const active = (await services.users.list()).filter((u) => u.status === "active");
      const results: UserTickResult[] = [];
      const { skipped } = await forEachWithinDeadline(
        active,
        {
          concurrency: config.concurrency,
          deadline: started + config.budgetMs,
          now: Date.now,
          onError: (user, error) => {
            console.error(`daily work failed for ${user.email}`, error);
          },
        },
        async (user) => {
          const result = await dayFor(user);
          if (result) results.push(result);
        },
      );
      return { tracking, users: results, skipped };
    } finally {
      running = false;
    }
  };
};
