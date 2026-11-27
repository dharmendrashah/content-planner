import {
  type Brief,
  BriefSchema,
  type Platform,
  PostFormatSchema,
  type Rng,
  type Task,
  chooseArm,
  longestSharedWordRun,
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
import { BRIEF_SYSTEM, briefPrompt } from "./prompts";
import type { Candidate } from "./rank-posts";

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
  readonly explorationFloor?: number;
}

export class NoHealthyPlatformError extends Error {
  constructor() {
    super("No platform has fresh data and ranked candidates today. Check the Health page.");
    this.name = "NoHealthyPlatformError";
  }
}

export class BriefTooCloseError extends Error {
  constructor(readonly sharedWords: number) {
    super(`The brief repeats ${sharedWords} words from the source in a row. It must recreate the pattern, not the text.`);
    this.name = "BriefTooCloseError";
  }
}

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

const briefText = (brief: Brief): string =>
  [brief.hook, brief.caption, brief.script ?? "", ...brief.structure.map((s) => s.note)].join("\n");

export class BuildDailyTask {
  constructor(private readonly deps: BuildDailyTaskDeps) {}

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
      const brief = await this.writeBrief({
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

  private async writeBrief(input: Omit<Parameters<typeof briefPrompt>[0], "feedback">): Promise<Brief> {
    const limit = this.deps.maxSharedWords ?? 12;
    const sourceTexts = [input.source.text, input.enrichment?.fullText, input.enrichment?.transcript].filter(
      (t): t is string => typeof t === "string" && t.length > 0,
    );
    let feedback: string | undefined;
    let shared = 0;

    for (let attempt = 0; attempt < 2; attempt++) {
      const brief = await this.deps.llm.generateObject({
        schema: BriefSchema,
        system: BRIEF_SYSTEM,
        prompt: briefPrompt({ ...input, ...(feedback === undefined ? {} : { feedback }) }),
      });
      shared = Math.max(...sourceTexts.map((t) => longestSharedWordRun(briefText(brief), t)));
      if (shared < limit) {
        return { ...brief, inspiration: { url: input.source.url, authorHandle: input.source.authorHandle } };
      }
      feedback = `You repeated ${shared} words from the source in a row. Rewrite every line in new words.`;
    }
    throw new BriefTooCloseError(shared);
  }
}
