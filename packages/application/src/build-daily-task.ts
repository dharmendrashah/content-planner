import {
  type NicheProfile,
  PLATFORMS,
  PLATFORM_FORMATS,
  type Platform,
  PostFormatSchema,
  type Rng,
  type Task,
  type ArmStats,
  chooseArm,
  localDate,
  needsSamples,
} from "@planner/domain";
import { NoApprovedNicheError } from "./collect-posts";
import type {
  Clock,
  Enricher,
  Enrichment,
  LlmClient,
  Playbook,
  NicheRepository,
  PlaybookRepository,
  CollectorRunRepository,
  StoredPost,
  TaskRepository,
} from "./ports";
import type { SampleMaker } from "./generate-samples";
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
  readonly concurrency?: number;
  readonly samples?: SampleMaker;
  /** The timezone whose calendar date a task belongs to. Defaults to UTC. */
  readonly timezone?: string;
}

export class NoHealthyPlatformError extends Error {
  constructor(reasons: string) {
    super(`No platform could produce a task today. ${reasons}`);
    this.name = "NoHealthyPlatformError";
  }
}

export interface SkippedPlatform {
  readonly platform: Platform;
  readonly reason: string;
}

export interface DailyTasksResult {
  readonly date: string;
  readonly tasks: Task[];
  readonly skipped: SkippedPlatform[];
}

export interface BuildOptions {
  readonly platforms?: readonly Platform[];
}


interface Shared {
  readonly date: string;
  readonly niche: NicheProfile;
  readonly stats: ArmStats[];
  readonly used: Set<string>;
  readonly healthy: ReadonlySet<Platform>;
  readonly playbook: Playbook | null;
}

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

  /** One task per platform per day. Platforms that already have today's task are left alone. */
  async execute(options: BuildOptions = {}): Promise<DailyTasksResult> {
    const date = localDate(this.deps.clock.now(), this.deps.timezone ?? "UTC");
    const niche = await this.deps.niche.getApproved();
    if (!niche) throw new NoApprovedNicheError();

    const wanted = PLATFORMS.filter((p) => options.platforms === undefined || options.platforms.includes(p));
    const existing = await this.deps.tasks.listByDate(date);
    const shared: Shared = {
      date,
      niche,
      stats: await this.deps.tasks.armStats(),
      used: await this.deps.tasks.usedSourcePostIds(),
      healthy: await this.deps.runs.healthyPlatforms(),
      playbook: await this.deps.playbooks.getActive(),
    };

    const results = await this.inBatches(wanted, async (platform): Promise<Task | SkippedPlatform> => {
      const done = existing.find((t) => t.platform === platform);
      if (done) return done;
      return this.buildFor(platform, shared);
    });

    const tasks = results.filter((r): r is Task => "id" in r);
    const skipped = results.filter((r): r is SkippedPlatform => !("id" in r));
    if (tasks.length === 0 && existing.length === 0) {
      throw new NoHealthyPlatformError(skipped.map((s) => `${s.platform}: ${s.reason}`).join("; "));
    }
    return { date, tasks, skipped };
  }

  private async buildFor(platform: Platform, shared: Shared): Promise<Task | SkippedPlatform> {
    if (!shared.healthy.has(platform)) {
      return { platform, reason: "no fresh posts. Run collection for this platform on the Health page" };
    }
    try {
      const known = shared.stats.filter((a) => a.arm.platform === platform);
      const stats: ArmStats[] =
        known.length > 0 ? known : PLATFORM_FORMATS[platform].map((format) => ({ arm: { platform, format }, pulls: 0, totalReward: 0 }));
      const arm = chooseArm(stats, this.deps.rng, {
        healthy: new Set([platform]),
        ...(this.deps.explorationFloor === undefined ? {} : { explorationFloor: this.deps.explorationFloor }),
      });
      if (!arm) return { platform, reason: "no post format is available" };

      const candidates = await this.deps.ranker.execute([platform]);
      const source = candidates.find((c) => !shared.used.has(c.post.id))?.post;
      if (!source) return { platform, reason: "no unused, relevant posts to recreate" };
      shared.used.add(source.id);

      const format = PostFormatSchema.parse(arm.format);
      const enrichment = await this.tryEnrich(source);
      const { brief } = await this.briefWriter.execute({
        niche: shared.niche,
        source,
        enrichment,
        format,
        playbook: shared.playbook?.content ?? "",
      });
      const task = await this.deps.tasks.insert({
        date: shared.date,
        platform,
        format,
        sourcePostId: source.id,
        brief,
        playbookId: shared.playbook?.id ?? null,
      });
      return await this.withSamples(task);
    } catch (error) {
      return { platform, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Sample posts are a bonus. If writing them fails the task stands, and the page offers to try again. */
  private async withSamples(task: Task): Promise<Task> {
    if (!this.deps.samples || !needsSamples(task.platform, task.format)) return task;
    try {
      const { samples } = await this.deps.samples.execute({ taskId: task.id });
      return samples.length > 0 ? { ...task, brief: { ...task.brief, samples: [...samples] } } : task;
    } catch {
      return task;
    }
  }

  private async inBatches<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
    const size = Math.max(1, this.deps.concurrency ?? 4);
    const out: R[] = [];
    for (let i = 0; i < items.length; i += size) {
      out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
    }
    return out;
  }

  private async tryEnrich(source: StoredPost): Promise<Enrichment | null> {
    try {
      return await this.deps.enricher.enrich(source);
    } catch {
      return null;
    }
  }
}
