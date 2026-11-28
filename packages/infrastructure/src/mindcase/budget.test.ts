import { describe, expect, it } from "vitest";
import { PLATFORMS } from "@planner/domain";
import { RECORD_PRICE_INR, estimateCostInr, planQuotas } from "./budget";

const cost = (quotas: Record<string, number>): number => PLATFORMS.reduce((sum, p) => sum + estimateCostInr(p, quotas[p] ?? 0), 0);

describe("estimateCostInr", () => {
  it("multiplies records by the platform's price per record", () => {
    expect(estimateCostInr("reddit", 10)).toBeCloseTo(5, 5);
    expect(estimateCostInr("linkedin", 5)).toBeCloseTo(1, 5);
    expect(estimateCostInr("x", 0)).toBe(0);
  });
  it("uses Mindcase's published prices, so Reddit costs the most and X and YouTube the least", () => {
    const ordered = [...PLATFORMS].sort((a, b) => RECORD_PRICE_INR[b] - RECORD_PRICE_INR[a]);
    expect(ordered[0]).toBe("reddit");
    expect(ordered.slice(-2).sort()).toEqual(["x", "youtube"]);
  });
});

describe("planQuotas", () => {
  it("never plans more than the budget, and gives every platform at least the floor when it fits", () => {
    const quotas = planQuotas({ budgetInr: 8 });
    expect(cost(quotas)).toBeLessThanOrEqual(8);
    for (const p of PLATFORMS) expect(quotas[p]).toBeGreaterThanOrEqual(5);
  });

  it("spends what is left on the cheapest platforms, up to the cap", () => {
    const quotas = planQuotas({ budgetInr: 8, cap: 25 });
    expect(quotas.youtube).toBeGreaterThan(quotas.reddit);
    expect(quotas.x).toBeGreaterThanOrEqual(quotas.reddit);
    for (const p of PLATFORMS) expect(quotas[p]).toBeLessThanOrEqual(25);
  });

  it("shrinks every platform together when the budget cannot cover the floor", () => {
    const quotas = planQuotas({ budgetInr: 3 });
    expect(cost(quotas)).toBeLessThanOrEqual(3);
    for (const p of PLATFORMS) expect(quotas[p]).toBeGreaterThanOrEqual(1);
  });

  it("grows with the budget", () => {
    const small = cost(planQuotas({ budgetInr: 8 }));
    const large = cost(planQuotas({ budgetInr: 30 }));
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThanOrEqual(30);
  });

  it("is a daily plan of about eight rupees at the default budget", () => {
    const total = cost(planQuotas({ budgetInr: 8 }));
    expect(total).toBeGreaterThan(7);
    expect(total).toBeLessThanOrEqual(8);
  });
});
