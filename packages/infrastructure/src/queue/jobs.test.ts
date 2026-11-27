import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgBoss } from "pg-boss";
import type { Platform } from "@planner/domain";
import { startTestDatabase, type TestDatabase } from "../db/testing";
import { BUILD_TASK_JOB, DEFAULT_SCHEDULE, collectJob, registerJobs, startBoss } from "./jobs";

let database: TestDatabase;
let boss: PgBoss;
const collected: Platform[] = [];
let built = 0;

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
      [...Object.keys(DEFAULT_SCHEDULE.collectCron).map((p) => collectJob(p as Platform)), BUILD_TASK_JOB].sort(),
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
