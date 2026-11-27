import { z } from "zod";

export const VerdictSchema = z.object({
  score: z.number().min(0).max(10),
  strengths: z.array(z.string()).max(6),
  problems: z.array(z.string()).max(8),
  fixes: z.array(z.string()).max(6),
  fabricatedClaims: z.boolean().default(false),
});
export type Verdict = z.infer<typeof VerdictSchema>;

export interface JudgeReport extends Verdict {
  readonly step: string;
  readonly subject: string;
  readonly kind: "llm" | "rules";
  readonly pass: boolean;
}

export interface RuleCheck {
  readonly name: string;
  readonly pass: boolean;
  readonly detail: string;
}

export const rulesReport = (step: string, subject: string, checks: readonly RuleCheck[]): JudgeReport => {
  const failed = checks.filter((c) => !c.pass);
  return {
    step,
    subject,
    kind: "rules",
    pass: failed.length === 0,
    score: checks.length === 0 ? 0 : Math.round((10 * (checks.length - failed.length)) / checks.length * 10) / 10,
    strengths: checks.filter((c) => c.pass).map((c) => `${c.name}: ${c.detail}`),
    problems: failed.map((c) => `${c.name}: ${c.detail}`),
    fixes: [],
    fabricatedClaims: false,
  };
};
