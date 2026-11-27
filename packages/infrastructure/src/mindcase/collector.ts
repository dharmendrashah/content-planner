import type { CollectedBatch, CollectionPlan, Collector } from "@planner/application";
import type { Platform } from "@planner/domain";
import { finalize, statusFor } from "../collectors/shared";
import { MindcaseError, type MindcaseClient } from "./client";
import { PLATFORM_SPECS, type PlatformSpec } from "./platforms";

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
  ) {
    this.platform = platform;
    this.spec = PLATFORM_SPECS[platform];
  }

  async collect(plan: CollectionPlan): Promise<CollectedBatch> {
    const calls = this.spec.calls(plan.niche, 0, this.now());
    const perCall = Math.max(10, Math.ceil(plan.limit / Math.max(calls.length, 1)));
    const planned = this.spec.calls(plan.niche, perCall, this.now());

    const rows: unknown[] = [];
    const errors: MindcaseError[] = [];
    for (const params of planned) {
      try {
        const result = await this.client.run(this.spec.agent, params);
        this.runs.push({ agent: this.spec.agent, params, rows: result.length });
        rows.push(...result);
      } catch (error) {
        if (!(error instanceof MindcaseError)) throw error;
        errors.push(error);
        this.runs.push({ agent: this.spec.agent, params, rows: 0, error: error.message });
        if (error.kind === "balance" || error.kind === "auth") break;
      }
    }

    if (rows.length === 0 && errors.length > 0) {
      const worst = errors[0];
      const status = worst?.kind === "rate_limited" ? "rate_limited" : "failed";
      return { status, posts: [], invalidCount: 0, error: worst?.message ?? "Mindcase failed" };
    }

    const candidates = rows.map((r) => this.spec.map(r)).filter((c): c is Record<string, unknown> => c !== null);
    const { posts, invalidCount } = finalize(candidates, candidates.length, plan.limit);
    return {
      status: statusFor(posts.length, invalidCount),
      posts,
      invalidCount,
      ...(errors.length > 0 ? { error: `${errors.length} of ${planned.length} calls failed: ${errors[0]?.message ?? ""}` } : {}),
    };
  }
}
