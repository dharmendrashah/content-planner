import { describe, expect, it } from "vitest";
import { type ArmStats, chooseArm, createRng } from "./index";

const arm = (platform: ArmStats["arm"]["platform"], format: string, pulls: number, reward: number): ArmStats => ({
  arm: { platform, format },
  pulls,
  totalReward: reward,
});

describe("createRng", () => {
  it("is deterministic for a seed", () => {
    const a = createRng(7);
    const b = createRng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("chooseArm", () => {
  const healthy = new Set(["reddit", "x", "linkedin"] as const);

  it("returns null when no platform is healthy", () => {
    expect(chooseArm([arm("reddit", "discussion", 5, 3)], createRng(1), { healthy: new Set() })).toBeNull();
  });

  it("never picks an unhealthy platform", () => {
    const stats = [arm("reddit", "discussion", 10, 9), arm("x", "thread", 10, 1)];
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      expect(chooseArm(stats, rng, { healthy: new Set(["x"]) })?.platform).toBe("x");
    }
  });

  it("explores untried arms first (cold start)", () => {
    const stats = [arm("reddit", "discussion", 10, 9), arm("x", "thread", 0, 0)];
    expect(chooseArm(stats, createRng(5), { healthy })?.platform).toBe("x");
  });

  it("mostly exploits the better arm but still explores", () => {
    const stats = [arm("reddit", "discussion", 50, 45), arm("x", "thread", 50, 5), arm("linkedin", "text_post", 50, 5)];
    const rng = createRng(42);
    const counts: Record<string, number> = {};
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const picked = chooseArm(stats, rng, { healthy, explorationFloor: 0.2 });
      const key = picked?.platform ?? "none";
      counts[key] = (counts[key] ?? 0) + 1;
    }
    expect((counts["reddit"] ?? 0) / n).toBeGreaterThan(0.6);
    expect((counts["x"] ?? 0) / n).toBeGreaterThan(0.03);
  });
});
