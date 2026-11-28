import { median } from "./scoring";
import type { Platform } from "./platform";

export const HORIZONS = ["1h", "24h", "72h", "7d"] as const;
export type Horizon = (typeof HORIZONS)[number];

/**
 * The horizons that are actually read after a post goes live. Each read is a paid lookup, and only 72 hours feeds the
 * playbook, so 1 hour and 7 days stay valid horizons for old data but are no longer scheduled.
 */
export const TRACKED_HORIZONS = ["24h", "72h"] as const satisfies readonly Horizon[];

export const HORIZON_HOURS: Readonly<Record<Horizon, number>> = { "1h": 1, "24h": 24, "72h": 72, "7d": 168 };

export const DEFAULT_BASELINE = 20;

export const liftOf = (value: number, baseline: number): number => Math.log((value + 1) / (Math.max(baseline, 0) + 1));

export const baselineOf = (values: readonly number[]): number => (values.length === 0 ? DEFAULT_BASELINE : Math.max(median(values), 1));

const HOSTS: Readonly<Record<Platform, readonly string[]>> = {
  reddit: ["reddit.com", "www.reddit.com", "old.reddit.com"],
  x: ["x.com", "twitter.com", "www.x.com", "www.twitter.com"],
  linkedin: ["linkedin.com", "www.linkedin.com"],
  instagram: ["instagram.com", "www.instagram.com"],
  tiktok: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com"],
  youtube: ["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"],
  threads: ["threads.com", "www.threads.com", "threads.net", "www.threads.net"],
};

export const urlBelongsToPlatform = (platform: Platform, url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && HOSTS[platform].includes(parsed.hostname);
  } catch {
    return false;
  }
};

export interface OutcomeRow {
  readonly taskId: string;
  readonly platform: Platform;
  readonly format: string;
  readonly hookType: string;
  readonly topic: string;
  readonly lift: number;
}

export interface OutcomeGroup {
  readonly platform: Platform;
  readonly format: string;
  readonly hookType: string;
  readonly count: number;
  readonly meanLift: number;
  readonly taskIds: readonly string[];
}

export const aggregateOutcomes = (rows: readonly OutcomeRow[]): OutcomeGroup[] => {
  const groups = new Map<string, { row: OutcomeRow; lifts: number[]; ids: string[] }>();
  for (const row of rows) {
    const key = `${row.platform}|${row.format}|${row.hookType}`;
    const group = groups.get(key) ?? { row, lifts: [], ids: [] };
    group.lifts.push(row.lift);
    group.ids.push(row.taskId);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ row, lifts, ids }) => ({
      platform: row.platform,
      format: row.format,
      hookType: row.hookType,
      count: lifts.length,
      meanLift: lifts.reduce((a, b) => a + b, 0) / lifts.length,
      taskIds: ids,
    }))
    .sort((a, b) => b.meanLift - a.meanLift);
};
