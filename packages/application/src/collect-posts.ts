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
  readonly limitPerPlatform?: number;
}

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
    const settled = await Promise.all(
      targets.map((collector) => this.runOne(collector, niche, this.deps.limitPerPlatform ?? 50)),
    );
    return settled;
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
    };
    await this.deps.runs.record(run);
    return run;
  }
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
