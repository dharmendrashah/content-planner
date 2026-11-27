import type { NicheProfile } from "@planner/domain";
import type { BriefReview, BriefReviewInput, BriefReviewer } from "../write-brief";
import type { LlmJudge } from "./llm-judge";
import type { SampleReview, SampleReviewer } from "../write-samples";
import { judgeBrief, judgeSamples } from "./steps";

/** Lets an independent judge review each brief attempt. Its problems and fixes become the next attempt's feedback. */
export class JudgedBriefReviewer implements BriefReviewer {
  constructor(
    private readonly judge: LlmJudge,
    private readonly niche: () => Promise<NicheProfile | null>,
  ) {}

  async review(input: BriefReviewInput): Promise<BriefReview> {
    const niche = await this.niche();
    if (!niche) return { pass: true, score: 0, feedback: [] };
    const report = await judgeBrief(this.judge, {
      niche,
      platform: input.source.platform,
      format: input.format,
      source: input.source,
      brief: input.brief,
      ruleProblems: input.ruleProblems,
    });
    return { pass: report.pass, score: report.score, feedback: [...report.problems, ...report.fixes] };
  }
}

/** Lets the same independent judge review a set of sample posts before they are shown. */
export class JudgedSampleReviewer implements SampleReviewer {
  constructor(
    private readonly judge: LlmJudge,
    private readonly niche: () => Promise<NicheProfile | null>,
  ) {}

  async review(input: Parameters<SampleReviewer["review"]>[0]): Promise<SampleReview> {
    const niche = await this.niche();
    if (!niche) return { pass: true, score: 0, feedback: [] };
    const report = await judgeSamples(this.judge, { niche, platform: input.source.platform, source: input.source, samples: input.samples });
    return { pass: report.pass, score: report.score, feedback: [...report.problems, ...report.fixes] };
  }
}
