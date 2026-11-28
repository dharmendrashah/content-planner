import { describe, expect, it } from "vitest";
import type { Playbook } from "./ports";
import { WeeklyPlaybook } from "./weekly-playbook";

const IST = "Asia/Kolkata";

const make = (nowIso: string, lastCreated: string | null, result: Playbook | null = { id: "pb", content: "rules" }) => {
  const calls: string[] = [];
  const useCase = new WeeklyPlaybook({
    playbooks: {
      listVersions: () =>
        Promise.resolve(lastCreated ? [{ id: "old", content: "c", version: 1, active: true, createdAt: new Date(lastCreated), derivedFromRange: null }] : []),
    },
    update: { execute: () => { calls.push("update"); return Promise.resolve(result); } },
    clock: { now: () => new Date(nowIso) },
    timezone: IST,
  });
  return { useCase, calls };
};

describe("WeeklyPlaybook", () => {
  // 29 Nov 2026 is a Sunday. 07:00 IST is 01:30 UTC.
  it("runs on Sunday after 07:00 local when no playbook was written this week", async () => {
    const { useCase, calls } = make("2026-11-29T02:00:00Z", "2026-11-22T02:00:00Z");
    expect(await useCase.execute()).toBe(true);
    expect(calls).toEqual(["update"]);
  });
  it("runs when there has never been a playbook", async () => {
    expect(await make("2026-11-29T02:00:00Z", null).useCase.execute()).toBe(true);
  });
  it("waits until 07:00 local", async () => {
    const { useCase, calls } = make("2026-11-29T01:00:00Z", null); // 06:30 IST
    expect(await useCase.execute()).toBe(false);
    expect(calls).toEqual([]);
  });
  it("does nothing on other days", async () => {
    expect(await make("2026-11-30T02:00:00Z", null).useCase.execute()).toBe(false);
  });
  it("does not repeat once this week's playbook exists", async () => {
    const { useCase, calls } = make("2026-11-29T05:00:00Z", "2026-11-29T02:05:00Z");
    expect(await useCase.execute()).toBe(false);
    expect(calls).toEqual([]);
  });
});
