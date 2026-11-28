import type { CollectedBatch, CollectionPlan, Collector } from "@planner/application";
import type { Platform } from "@planner/domain";
import { finalize, statusFor } from "../collectors/shared";
import { estimateCostInr } from "./budget";
import { MindcaseError, type MindcaseClient } from "./client";
import { PLATFORM_SPECS, type PlatformSpec } from "./platforms";

const MIN_TEXT: Readonly<Record<Platform, number>> = { linkedin: 25, x: 25, reddit: 15, threads: 25, instagram: 10, tiktok: 10, youtube: 10 };

const shorten = (message: string): string => {
  const first = message.split(/\. /)[0] ?? message;
  return first.replace(/^Some of your input could not be used.*$/, "input could not be used").slice(0, 120);
};

const URL_PATTERN = /https?:\/\/\S+/g;

/** Drops link-only posts and repeats of the same text, which waste ranking slots. These are skipped on purpose, not counted invalid. */
export const dropEmptyAndRepeats = <T extends { text?: unknown }>(candidates: readonly T[], minText: number): T[] => {
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const candidate of candidates) {
    const text = typeof candidate.text === "string" ? candidate.text : "";
    const plain = text.replace(URL_PATTERN, " ").replace(/\s+/g, " ").trim();
    if (plain.length < minText) continue;
    const key = plain.toLowerCase().slice(0, 160);
    if (plain.length >= 40 && seen.has(key)) continue;
    seen.add(key);
    kept.push(candidate);
  }
  return kept;
};

/** A short label for a call, so a failure says which subreddit, query or hashtag caused it. */
export const describeCall = (params: Record<string, unknown>): string => {
  const subreddit = typeof params["urls"] === "string" ? /reddit\.com\/r\/([^/?]+)/.exec(params["urls"])?.[1] : undefined;
  if (subreddit) return `r/${subreddit}`;
  for (const key of ["query", "searchQueries", "queries", "keyword", "hashtags", "urls", "inputs"]) {
    const value = params[key];
    const text = Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : undefined;
    if (text) return `"${text.slice(0, 60)}"`;
  }
  return "unknown call";
};

export interface RunRecord {
  readonly agent: string;
  readonly params: Record<string, unknown>;
  readonly rows: number;
  readonly error?: string;
}

export class MindcaseCollector implements Collector {
  readonly platform: Platform;
  private readonly spec: PlatformSpec;
  readonly runs: RunRecord[] = [];

  constructor(
    platform: Platform,
    private readonly client: Pick<MindcaseClient, "run">,
    private readonly now: () => Date = () => new Date(),
    private readonly minText: number = MIN_TEXT[platform],
  ) {
    this.platform = platform;
    this.spec = PLATFORM_SPECS[platform];
  }

  /** The most one collection can cost: it asks for `limit` records, and Mindcase bills each record returned. */
  estimateCostInr(limit: number): number {
    return estimateCostInr(this.platform, Math.max(1, limit));
  }

  async collect(plan: CollectionPlan): Promise<CollectedBatch> {
    const now = this.now();
    const planned = this.spec.calls(plan.niche, Math.max(1, plan.limit), now, Math.floor(now.getTime() / 86_400_000));

    const rows: unknown[] = [];
    const errors: { error: MindcaseError; call: string }[] = [];
    for (const params of planned) {
      try {
        const result = await this.client.run(this.spec.agent, params);
        this.runs.push({ agent: this.spec.agent, params, rows: result.length });
        rows.push(...result);
      } catch (error) {
        if (!(error instanceof MindcaseError)) throw error;
        errors.push({ error, call: describeCall(params) });
        this.runs.push({ agent: this.spec.agent, params, rows: 0, error: error.message });
        if (error.kind === "balance" || error.kind === "auth") break;
      }
    }

    const costInr = estimateCostInr(this.platform, rows.length);

    if (rows.length === 0 && errors.length > 0) {
      const worst = errors[0]?.error;
      const status = worst?.kind === "rate_limited" ? "rate_limited" : "failed";
      return { status, posts: [], invalidCount: 0, error: worst?.message ?? "Mindcase failed", costInr };
    }

    const mapped = rows.map((r) => this.spec.map(r)).filter((c): c is Record<string, unknown> => c !== null);
    const validated = finalize(mapped, mapped.length, Number.MAX_SAFE_INTEGER);
    const posts = dropEmptyAndRepeats(validated.posts, this.minText).slice(0, plan.limit);
    const invalidCount = validated.invalidCount;
    return {
      status: statusFor(posts.length, invalidCount),
      posts,
      invalidCount,
      costInr,
      ...(errors.length > 0 ? { error: `${errors.length} of ${planned.length} calls failed. ${errors.slice(0, 2).map((e) => `${e.call}: ${shorten(e.error.message)}`).join("; ")}` } : {}),
    };
  }
}
