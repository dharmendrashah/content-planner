import { type Platform, type Sample, needsSamples } from "@planner/domain";
import { TaskNotFoundError } from "./errors";
import type { SamplePlatform } from "./judges/rules";
import type { AnalysisRepository, NicheRepository, PostRepository, TaskRepository } from "./ports";
import { NoApprovedNicheError } from "./collect-posts";
import type { WriteSamples } from "./write-samples";

export interface SampleMaker {
  execute(input: { taskId: string }): Promise<{ samples: readonly Sample[]; passed: boolean }>;
}

const isSamplePlatform = (platform: Platform): platform is SamplePlatform =>
  platform === "x" || platform === "threads" || platform === "reddit" || platform === "linkedin";

export class GenerateSamples implements SampleMaker {
  constructor(
    private readonly deps: {
      readonly tasks: TaskRepository;
      readonly posts: PostRepository;
      readonly analyses: AnalysisRepository;
      readonly niche: NicheRepository;
      readonly writer: WriteSamples;
    },
  ) {}

  async execute(input: { taskId: string }): Promise<{ samples: readonly Sample[]; passed: boolean }> {
    const task = await this.deps.tasks.findById(input.taskId);
    if (!task) throw new TaskNotFoundError(input.taskId);
    if (!isSamplePlatform(task.platform) || !needsSamples(task.platform, task.format)) return { samples: [], passed: true };

    const [source, analysis, niche] = await Promise.all([
      this.deps.posts.findById(task.sourcePostId),
      this.deps.analyses.find(task.sourcePostId),
      this.deps.niche.getApproved(),
    ]);
    if (!source) throw new Error(`The source post for task ${task.id} is no longer stored.`);
    if (!niche) throw new NoApprovedNicheError();

    const result = await this.deps.writer.execute({ niche, source, brief: task.brief, platform: task.platform, analysis });
    if (result.samples.length > 0) await this.deps.tasks.saveSamples(task.id, result.samples);
    return result;
  }
}
