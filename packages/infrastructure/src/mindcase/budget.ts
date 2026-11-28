import { PLATFORMS, type Platform } from "@planner/domain";

/**
 * Rupees per record returned, from Mindcase's published prices (dollars per record, billed at 100 rupees to the dollar,
 * which matches the usage table). X is set a little above its list price because its measured bill ran higher.
 */
export const RECORD_PRICE_INR: Readonly<Record<Platform, number>> = {
  linkedin: 0.2,
  x: 0.06,
  reddit: 0.5,
  instagram: 0.2,
  tiktok: 0.2,
  youtube: 0.05,
  threads: 0.25,
};

export const estimateCostInr = (platform: Platform, records: number): number => RECORD_PRICE_INR[platform] * Math.max(0, records);

export interface QuotaOptions {
  readonly budgetInr: number;
  readonly prices?: Readonly<Record<Platform, number>>;
  /** Records every platform gets first, so each one has fresh candidates every day. */
  readonly floor?: number;
  /** The most records any one platform gets. */
  readonly cap?: number;
}

/**
 * How many records to ask each platform for in one day, so the whole day stays within the budget.
 * Everyone gets the floor. What is left goes to the cheapest platforms first. If even the floor is too much,
 * every platform is scaled down together.
 */
export const planQuotas = (options: QuotaOptions): Record<Platform, number> => {
  const prices = options.prices ?? RECORD_PRICE_INR;
  const floor = options.floor ?? 5;
  const cap = options.cap ?? 25;
  const total = (q: Record<Platform, number>): number => PLATFORMS.reduce((sum, p) => sum + q[p] * prices[p], 0);

  const quotas = Object.fromEntries(PLATFORMS.map((p) => [p, floor])) as Record<Platform, number>;
  const floorCost = total(quotas);
  if (floorCost > options.budgetInr) {
    for (const p of PLATFORMS) quotas[p] = Math.max(1, Math.floor((floor * options.budgetInr) / floorCost));
    return quotas;
  }

  const cheapestFirst = [...PLATFORMS].sort((a, b) => prices[a] - prices[b]);
  let spent = floorCost;
  for (const p of cheapestFirst) {
    const room = Math.floor((options.budgetInr - spent) / prices[p]);
    const extra = Math.max(0, Math.min(room, cap - quotas[p]));
    quotas[p] += extra;
    spent += extra * prices[p];
  }
  return quotas;
};
