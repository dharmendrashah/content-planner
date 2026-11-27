import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgBoss } from "pg-boss";
import type { Platform } from "@planner/domain";
import { startTestDatabase, type TestDatabase } from "../db/testing";
import { BUILD_TASK_JOB, DEFAULT_SCHEDULE, PLAYBOOK_JOB, collectJob, registerJobs, startBoss } from "./jobs";
import { PgBossTrackingScheduler, TRACK_JOB, isTrackPayload, type TrackPayload } from "./tracking";

let database: TestDatabase;
let boss: PgBoss;
const collected: Platform[] = [];
let built = 0;
const tracked: TrackPayload[] = [];
let playbooks = 0;

beforeAll(async () => {
  database = await startTestDatabase();
  boss = await startBoss(database.container.getConnectionUri());
  await registerJobs(boss, {
    collect: (platform) => {
      collected.push(platform);
      return Promise.resolve();
    },
    buildDailyTask: () => {
      built++;
      return Promise.resolve();
    },
    trackMetrics: (payload) => {
      tracked.push(payload);
      return Promise.resolve();
    },
    updatePlaybook: () => {
      playbooks++;
      return Promise.resolve();
    },
  });
});

afterAll(async () => {
  await boss.stop();
  await database.stop();
});

const waitFor = async (check: () => boolean, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting for job");
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe("registerJobs", () => {
  it("schedules one collect job per platform plus the daily task job", async () => {
    const schedules = await boss.getSchedules();
    const names = schedules.map((s) => s.name).sort();
    expect(names).toEqual(
      [...Object.keys(DEFAULT_SCHEDULE.collectCron).map((p) => collectJob(p as Platform)), BUILD_TASK_JOB, PLAYBOOK_JOB].sort(),
    );
  });

  it("runs the matching handler when a job is sent", async () => {
    await boss.send(collectJob("reddit"));
    await boss.send(BUILD_TASK_JOB);
    await waitFor(() => collected.length > 0 && built > 0);
    expect(collected).toContain("reddit");
    expect(built).toBeGreaterThan(0);
  });
});

describe("tracking", () => {
  it("validates payloads", () => {
    expect(isTrackPayload({ taskId: "t", postId: "p", horizon: "24h" })).toBe(true);
    expect(isTrackPayload({ taskId: "t", postId: "p", horizon: "99h" })).toBe(false);
    expect(isTrackPayload(null)).toBe(false);
  });

  it("runs a scheduled tracking job and de-duplicates the same post and horizon", async () => {
    const scheduler = new PgBossTrackingScheduler(boss);
    const job = { taskId: "t1", postId: "p1", horizon: "1h" as const, runAt: new Date() };
    await scheduler.schedule(job);
    await scheduler.schedule(job);
    await waitFor(() => tracked.length > 0);
    await new Promise((r) => setTimeout(r, 1500));
    expect(tracked.filter((t) => t.postId === "p1")).toHaveLength(1);
  });

  it("runs the playbook job when sent", async () => {
    await boss.send(PLAYBOOK_JOB);
    await waitFor(() => playbooks > 0);
    expect(playbooks).toBeGreaterThan(0);
    expect(TRACK_JOB).toBe("track-metrics");
  });
});
