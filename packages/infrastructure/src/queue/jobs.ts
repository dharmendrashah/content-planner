import { PgBoss } from "pg-boss";
import { PLATFORMS, type Platform } from "@planner/domain";
import { TRACK_JOB, isTrackPayload, type TrackPayload } from "./tracking";

export const collectJob = (platform: Platform): string => `collect-${platform}`;
export const BUILD_TASK_JOB = "build-daily-task";
export const PLAYBOOK_JOB = "update-playbook";

export interface JobHandlers {
  collect(platform: Platform): Promise<void>;
  buildDailyTask(): Promise<void>;
  trackMetrics(payload: TrackPayload): Promise<void>;
  updatePlaybook(): Promise<void>;
}

export interface JobSchedule {
  readonly timezone: string;
  readonly collectCron: Readonly<Record<Platform, string>>;
  readonly buildTaskCron: string;
  readonly playbookCron: string;
}

export const DEFAULT_SCHEDULE: JobSchedule = {
  timezone: "UTC",
  collectCron: {
    reddit: "0 4 * * *",
    tiktok: "15 4 * * *",
    x: "30 4 * * *",
    instagram: "45 4 * * *",
    linkedin: "0 5 * * *",
    youtube: "15 5 * * *",
    threads: "30 5 * * *",
  },
  buildTaskCron: "0 6 * * *",
  playbookCron: "0 7 * * 0",
};

export const startBoss = async (connectionString: string): Promise<PgBoss> => {
  const boss = new PgBoss(connectionString);
  boss.on("error", (error) => {
    console.error("pg-boss error", error);
  });
  await boss.start();
  return boss;
};

export const startBossClient = async (connectionString: string): Promise<PgBoss> => {
  const boss = new PgBoss({ connectionString, supervise: false, schedule: false });
  boss.on("error", (error) => {
    console.error("pg-boss error", error);
  });
  await boss.start();
  // A client that only sends or fetches tracking jobs has not run registerJobs, so make sure the queue exists. Safe to repeat.
  await boss.createQueue(TRACK_JOB);
  return boss;
};

export const registerJobs = async (
  boss: PgBoss,
  handlers: JobHandlers,
  schedule: JobSchedule = DEFAULT_SCHEDULE,
): Promise<void> => {
  for (const platform of PLATFORMS) {
    const name = collectJob(platform);
    await boss.createQueue(name);
    await boss.work(name, async () => {
      await handlers.collect(platform);
    });
    await boss.schedule(name, schedule.collectCron[platform], null, { tz: schedule.timezone });
  }
  await boss.createQueue(BUILD_TASK_JOB);
  await boss.work(BUILD_TASK_JOB, async () => {
    await handlers.buildDailyTask();
  });
  await boss.schedule(BUILD_TASK_JOB, schedule.buildTaskCron, null, { tz: schedule.timezone });

  await boss.createQueue(TRACK_JOB);
  await boss.work(TRACK_JOB, async (jobs) => {
    for (const job of jobs) {
      if (isTrackPayload(job.data)) await handlers.trackMetrics(job.data);
    }
  });

  await boss.createQueue(PLAYBOOK_JOB);
  await boss.work(PLAYBOOK_JOB, async () => {
    await handlers.updatePlaybook();
  });
  await boss.schedule(PLAYBOOK_JOB, schedule.playbookCron, null, { tz: schedule.timezone });
};
