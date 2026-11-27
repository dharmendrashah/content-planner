import type { NicheProfile } from "@planner/domain";
import type { BriefReview, BriefReviewInput, BriefReviewer } from "../write-brief";
import type { LlmJudge } from "./llm-judge";
import { judgeBrief } from "./steps";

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
