import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgBoss } from "pg-boss";
import { startTestDatabase, type TestDatabase } from "../db/testing";
import { drainQueue } from "./drain";
import { startBossClient } from "./jobs";
import { PgBossTrackingScheduler, TRACK_JOB, isTrackPayload } from "./tracking";

let database: TestDatabase;
let boss: PgBoss;

beforeAll(async () => {
  database = await startTestDatabase();
  // A client that never ran registerJobs, like the web app and the serverless tick.
  boss = await startBossClient(database.container.getConnectionUri());
});
afterAll(async () => {
  await boss.stop();
  await database.stop();
});

describe("a bare pg-boss client", () => {
  it("can schedule a tracking job and a later client can fetch and finish it", async () => {
    await new PgBossTrackingScheduler(boss).schedule({ taskId: "t1", postId: "p1", horizon: "1h", runAt: new Date(Date.now() - 1000) });

    const seen: unknown[] = [];
    const result = await drainQueue(
      {
        fetch: async (name, options) => (await boss.fetch(name, options)).map((job) => ({ id: job.id, data: job.data })),
        complete: (name, id) => boss.complete(name, id),
        fail: (name, id, data) => boss.fail(name, id, data),
      },
      TRACK_JOB,
      (job) => {
        if (!isTrackPayload(job.data)) return Promise.reject(new Error("bad payload"));
        seen.push(job.data);
        return Promise.resolve();
      },
    );

    expect(result).toEqual({ completed: 1, failed: 0 });
    expect(seen).toEqual([{ taskId: "t1", postId: "p1", horizon: "1h" }]);
  });

  it("leaves a job that is not due yet alone", async () => {
    await new PgBossTrackingScheduler(boss).schedule({ taskId: "t2", postId: "p2", horizon: "7d", runAt: new Date(Date.now() + 3_600_000) });
    expect(await boss.fetch(TRACK_JOB, { batchSize: 5 })).toEqual([]);
  });
});
