import { type Brief, BriefSchema, type NicheProfile, type PostFormat } from "@planner/domain";
import { BriefTooCloseError } from "./errors";
import { checkBrief } from "./judges/rules";
import type { Enrichment, LlmClient, StoredPost } from "./ports";
import { BRIEF_SYSTEM, briefPrompt } from "./prompts";

export interface BriefReviewInput {
  readonly brief: Brief;
  readonly source: StoredPost;
  readonly format: PostFormat;
  readonly ruleProblems: readonly string[];
}

export interface BriefReview {
  readonly pass: boolean;
  readonly score: number;
  readonly feedback: readonly string[];
}

export interface BriefReviewer {
  review(input: BriefReviewInput): Promise<BriefReview>;
}

export interface BriefAttempt {
  readonly brief: Brief;
  readonly sharedWords: number;
  readonly slop: readonly string[];
  readonly review: BriefReview | null;
}

export interface WriteBriefResult {
  readonly brief: Brief;
  readonly passed: boolean;
  readonly attempts: readonly BriefAttempt[];
}

export interface WriteBriefInput {
  readonly niche: NicheProfile;
  readonly source: StoredPost;
  readonly enrichment: Enrichment | null;
  readonly format: PostFormat;
  readonly playbook: string;
}

export class WriteBrief {
  constructor(
    private readonly deps: {
      readonly llm: LlmClient;
      readonly reviewer?: BriefReviewer;
      readonly maxAttempts?: number;
      readonly maxSharedWords?: number;
    },
  ) {}

  async execute(input: WriteBriefInput): Promise<WriteBriefResult> {
    const maxAttempts = this.deps.maxAttempts ?? 2;
    const limit = this.deps.maxSharedWords ?? 12;
    const sourceTexts = [input.source.text, input.enrichment?.fullText, input.enrichment?.transcript].filter(
      (t): t is string => typeof t === "string" && t.length > 0,
    );

    const attempts: BriefAttempt[] = [];
    let feedback: string[] = [];

    for (let n = 0; n < maxAttempts; n++) {
      const raw = await this.deps.llm.generateObject({
        schema: BriefSchema,
        system: BRIEF_SYSTEM,
        prompt: briefPrompt({ ...input, ...(feedback.length > 0 ? { feedback: feedback.join(" ") } : {}) }),
      });
      const brief: Brief = { ...raw, inspiration: { url: input.source.url, authorHandle: input.source.authorHandle } };
      const { report, shared, slop } = checkBrief({ brief, platform: input.source.platform, format: input.format, sourceTexts, maxSharedWords: limit });

      if (shared >= limit) {
        attempts.push({ brief, sharedWords: shared, slop: slop.map((s) => s.match), review: null });
        feedback = [`You repeated ${shared} words from the source in a row. Rewrite every line in new words.`];
        continue;
      }

      const review = this.deps.reviewer
        ? await this.deps.reviewer.review({ brief, source: input.source, format: input.format, ruleProblems: report.problems })
        : null;
      attempts.push({ brief, sharedWords: shared, slop: slop.map((s) => s.match), review });

      if (report.pass && (review?.pass ?? true)) return { brief, passed: true, attempts };
      feedback = [...report.problems, ...(review?.feedback ?? [])].slice(0, 8);
    }

    const usable = attempts.filter((a) => a.sharedWords < limit);
    const best = usable.sort((a, b) => (b.review?.score ?? 0) - (a.review?.score ?? 0))[0];
    if (!best) throw new BriefTooCloseError(Math.max(0, ...attempts.map((a) => a.sharedWords)));
    return { brief: best.brief, passed: false, attempts };
  }
}
