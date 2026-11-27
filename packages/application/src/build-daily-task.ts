import {
  type Platform,
  PostFormatSchema,
  type Rng,
  type Task,
  chooseArm,
} from "@planner/domain";
import { NoApprovedNicheError } from "./collect-posts";
import type {
  Clock,
  Enricher,
  Enrichment,
  LlmClient,
  NicheRepository,
  PlaybookRepository,
  CollectorRunRepository,
  StoredPost,
  TaskRepository,
} from "./ports";
import type { Candidate } from "./rank-posts";
import { type BriefReviewer, WriteBrief } from "./write-brief";

export interface Ranker {
  execute(platforms?: readonly Platform[]): Promise<Candidate[]>;
}

export interface BuildDailyTaskDeps {
  readonly tasks: TaskRepository;
  readonly runs: CollectorRunRepository;
  readonly niche: NicheRepository;
  readonly playbooks: PlaybookRepository;
  readonly ranker: Ranker;
  readonly enricher: Enricher;
  readonly llm: LlmClient;
  readonly rng: Rng;
  readonly clock: Clock;
  readonly maxSharedWords?: number;
  readonly maxBriefAttempts?: number;
  readonly briefReviewer?: BriefReviewer;
  readonly explorationFloor?: number;
}

export class NoHealthyPlatformError extends Error {
  constructor() {
    super("No platform has fresh data and ranked candidates today. Check the Health page.");
    this.name = "NoHealthyPlatformError";
  }
}

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

export class BuildDailyTask {
  private readonly briefWriter: WriteBrief;

  constructor(private readonly deps: BuildDailyTaskDeps) {
    this.briefWriter = new WriteBrief({
      llm: deps.llm,
      ...(deps.briefReviewer ? { reviewer: deps.briefReviewer } : {}),
      ...(deps.maxSharedWords === undefined ? {} : { maxSharedWords: deps.maxSharedWords }),
      ...(deps.maxBriefAttempts === undefined ? {} : { maxAttempts: deps.maxBriefAttempts }),
    });
  }

  async execute(): Promise<Task> {
    const date = isoDate(this.deps.clock.now());
    const existing = await this.deps.tasks.findByDate(date);
    if (existing) return existing;

    const niche = await this.deps.niche.getApproved();
    if (!niche) throw new NoApprovedNicheError();

    const stats = await this.deps.tasks.armStats();
    const used = await this.deps.tasks.usedSourcePostIds();
    const healthy = new Set(await this.deps.runs.healthyPlatforms());

    for (;;) {
      const arm = chooseArm(stats, this.deps.rng, {
        healthy,
        ...(this.deps.explorationFloor === undefined ? {} : { explorationFloor: this.deps.explorationFloor }),
      });
      if (!arm) throw new NoHealthyPlatformError();

      const candidates = await this.deps.ranker.execute([arm.platform]);
      const source = candidates.find((c) => !used.has(c.post.id))?.post;
      if (!source) {
        healthy.delete(arm.platform);
        continue;
      }

      const format = PostFormatSchema.parse(arm.format);
      const enrichment = await this.tryEnrich(source);
      const playbook = await this.deps.playbooks.getActive();
      const { brief } = await this.briefWriter.execute({
        niche,
        source,
        enrichment,
        format,
        playbook: playbook?.content ?? "",
      });

      return this.deps.tasks.insert({
        date,
        platform: arm.platform,
        format,
        sourcePostId: source.id,
        brief,
        playbookId: playbook?.id ?? null,
      });
    }
  }

  private async tryEnrich(source: StoredPost): Promise<Enrichment | null> {
    try {
      return await this.deps.enricher.enrich(source);
    } catch {
      return null;
    }
  }
}
