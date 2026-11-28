import { describe, expect, it } from "vitest";
import { type JobQueue, type QueuedJob, drainQueue } from "./drain";

const queueOf = (batches: QueuedJob[][]) => {
  const log: string[] = [];
  const queue: JobQueue = {
    fetch: () => Promise.resolve(batches.shift() ?? []),
    complete: (_n, id) => (log.push(`complete:${id}`), Promise.resolve()),
    fail: (_n, id, data) => (log.push(`fail:${id}:${JSON.stringify(data)}`), Promise.resolve()),
  };
  return { queue, log };
};

describe("drainQueue", () => {
  it("runs every ready job across batches, then stops", async () => {
    const { queue, log } = queueOf([[{ id: "a", data: 1 }, { id: "b", data: 2 }], [{ id: "c", data: 3 }]]);
    const seen: unknown[] = [];
    const result = await drainQueue(queue, "track", (j) => (seen.push(j.data), Promise.resolve()));
    expect(result).toEqual({ completed: 3, failed: 0 });
    expect(seen).toEqual([1, 2, 3]);
    expect(log).toEqual(["complete:a", "complete:b", "complete:c"]);
  });

  it("fails a job that throws and keeps going", async () => {
    const { queue, log } = queueOf([[{ id: "a", data: "bad" }, { id: "b", data: "ok" }]]);
    const result = await drainQueue(queue, "track", (j) => (j.data === "bad" ? Promise.reject(new Error("boom")) : Promise.resolve()));
    expect(result).toEqual({ completed: 1, failed: 1 });
    expect(log).toEqual(['fail:a:{"message":"boom"}', "complete:b"]);
  });

  it("stops at the job cap so one tick cannot run forever", async () => {
    const endless: JobQueue = {
      fetch: () => Promise.resolve([{ id: "x", data: null }]),
      complete: () => Promise.resolve(),
      fail: () => Promise.resolve(),
    };
    const result = await drainQueue(endless, "track", () => Promise.resolve(), { batchSize: 1, maxJobs: 5 });
    expect(result.completed).toBe(5);
  });

  it("does nothing when nothing is due", async () => {
    expect(await drainQueue(queueOf([]).queue, "track", () => Promise.resolve())).toEqual({ completed: 0, failed: 0 });
  });
});
