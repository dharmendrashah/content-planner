import { describe, expect, it } from "vitest";
import { forEachWithinDeadline } from "./pool";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("forEachWithinDeadline", () => {
  it("handles every item, never more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    const result = await forEachWithinDeadline([1, 2, 3, 4, 5, 6, 7], { concurrency: 3, deadline: Infinity, now: () => 0 }, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await delay(5);
      running--;
      done.push(n);
    });
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
    expect(result).toEqual({ handled: 7, skipped: 0 });
  });

  it("stops starting new items once the deadline has passed", async () => {
    let clock = 0;
    const started: number[] = [];
    const result = await forEachWithinDeadline([1, 2, 3, 4], { concurrency: 1, deadline: 100, now: () => clock }, (n) => {
      started.push(n);
      clock += 60;
      return Promise.resolve();
    });
    expect(started).toEqual([1, 2]);
    expect(result).toEqual({ handled: 2, skipped: 2 });
  });

  it("keeps going when one item fails, and reports it", async () => {
    const errors: unknown[] = [];
    const result = await forEachWithinDeadline(
      [1, 2, 3],
      { concurrency: 2, deadline: Infinity, now: () => 0, onError: (_item, error) => errors.push(error) },
      (n) => {
        return n === 2 ? Promise.reject(new Error("boom")) : Promise.resolve();
      },
    );
    expect(result).toEqual({ handled: 3, skipped: 0 });
    expect(errors).toHaveLength(1);
  });
});
