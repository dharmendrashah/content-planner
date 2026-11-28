import type { Platform } from "@planner/domain";
import type {
  Clock,
  CollectedBatch,
  Collector,
  CollectorRun,
  CollectorRunRepository,
  Embedder,
  NicheRepository,
  PostRepository,
  SnapshotRepository,
} from "./ports";

export interface CollectPostsDeps {
  readonly collectors: readonly Collector[];
  readonly posts: PostRepository;
  readonly snapshots: SnapshotRepository;
  readonly runs: CollectorRunRepository;
  readonly niche: NicheRepository;
  readonly embedder: Embedder;
  readonly clock: Clock;
  /** How many posts to ask for, for every platform or for each one. Defaults to 50. */
  readonly limitPerPlatform?: number | Partial<Record<Platform, number>>;
  /** The most that may be spent on paid collection in any rolling 24 hours, in rupees. No limit when unset. */
  readonly dailyBudgetInr?: number;
}

const DEFAULT_LIMIT = 50;
const DAY_MS = 86_400_000;

export class NoApprovedNicheError extends Error {
  constructor() {
    super("No approved niche profile yet. Approve one before collecting posts.");
    this.name = "NoApprovedNicheError";
  }
}

export class CollectPosts {
  constructor(private readonly deps: CollectPostsDeps) {}

  async execute(only?: Platform): Promise<CollectorRun[]> {
    const niche = await this.deps.niche.getApproved();
    if (!niche) throw new NoApprovedNicheError();

    const targets = this.deps.collectors.filter((c) => only === undefined || c.platform === only);
    const { allowed, refused, spent } = await this.withinBudget(targets);

    const settled = await Promise.all(allowed.map((collector) => this.runOne(collector, niche, this.limitFor(collector.platform))));
    const skipped = await Promise.all(refused.map((collector) => this.recordRefused(collector, spent)));
    return [...settled, ...skipped];
  }

  private limitFor(platform: Platform): number {
    const limit = this.deps.limitPerPlatform;
    return typeof limit === "number" ? limit : (limit?.[platform] ?? DEFAULT_LIMIT);
  }

  /** Keeps the collectors whose worst-case cost still fits in what is left of the budget, in order. */
  private async withinBudget(targets: readonly Collector[]): Promise<{ allowed: Collector[]; refused: Collector[]; spent: number }> {
    const budget = this.deps.dailyBudgetInr;
    if (budget === undefined) return { allowed: [...targets], refused: [], spent: 0 };

    const spent = await this.deps.runs.spentSince(new Date(this.deps.clock.now().getTime() - DAY_MS));
    let committed = spent;
    const allowed: Collector[] = [];
    const refused: Collector[] = [];
    for (const collector of targets) {
      const estimate = collector.estimateCostInr?.(this.limitFor(collector.platform)) ?? 0;
      if (estimate > 0 && committed + estimate > budget + 1e-9) {
        refused.push(collector);
      } else {
        allowed.push(collector);
        committed += estimate;
      }
    }
    return { allowed, refused, spent };
  }

  private async recordRefused(collector: Collector, spent: number): Promise<CollectorRun> {
    const now = this.deps.clock.now();
    const budget = this.deps.dailyBudgetInr ?? 0;
    const run: CollectorRun = {
      platform: collector.platform,
      startedAt: now,
      finishedAt: now,
      status: "budget_reached",
      itemCount: 0,
      invalidCount: 0,
      error: `Skipped to stay within the daily budget of ₹${budget}. About ₹${spent.toFixed(2)} was spent in the last 24 hours.`,
      costInr: 0,
    };
    await this.deps.runs.record(run);
    return run;
  }

  private async runOne(
    collector: Collector,
    niche: Parameters<Collector["collect"]>[0]["niche"],
    limit: number,
  ): Promise<CollectorRun> {
    const startedAt = this.deps.clock.now();
    let batch: CollectedBatch;
    try {
      batch = await collector.collect({ niche, limit });
    } catch (error) {
      batch = { status: "failed", posts: [], invalidCount: 0, error: errorMessage(error) };
    }

    let stored = 0;
    let status = batch.status;
    let error = batch.error ?? null;

    if (batch.posts.length > 0) {
      try {
        const vectors = await this.deps.embedder.embed(batch.posts.map((p) => p.text));
        for (const [i, post] of batch.posts.entries()) {
          const vector = vectors[i];
          const row = await this.deps.posts.upsert(
            post,
            vector ? { model: this.deps.embedder.model, vector } : null,
          );
          await this.deps.snapshots.append(row.id, this.deps.clock.now(), post.metrics);
          stored++;
        }
      } catch (e) {
        status = "failed";
        error = errorMessage(e);
      }
    }

    const run: CollectorRun = {
      platform: collector.platform,
      startedAt,
      finishedAt: this.deps.clock.now(),
      status,
      itemCount: stored,
      invalidCount: batch.invalidCount,
      error,
      costInr: batch.costInr ?? 0,
    };
    await this.deps.runs.record(run);
    return run;
  }
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
