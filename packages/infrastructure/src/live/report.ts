import type { JudgeReport } from "@planner/application";

export interface StepRecord {
  readonly title: string;
  readonly notes: readonly string[];
  readonly reports: readonly JudgeReport[];
}

export interface FinalPick {
  readonly label: string;
  readonly platform: string;
  readonly url: string;
  readonly evidence: string;
  readonly why: string;
  readonly body: string;
}

export interface RunSummary {
  readonly business: string;
  readonly startedAt: string;
  readonly spentUsd: number | null;
  readonly steps: readonly StepRecord[];
  readonly picks: readonly FinalPick[];
}

const mark = (r: JudgeReport): string => (r.pass ? "PASS" : "FAIL");

const reportBlock = (r: JudgeReport): string => {
  const lines = [`- **${mark(r)}** ${r.kind === "llm" ? "judge" : "rules"} · ${r.subject} · ${r.score.toFixed(1)}/10`];
  for (const s of r.strengths.slice(0, 3)) lines.push(`  - + ${s}`);
  for (const p of r.problems.slice(0, 4)) lines.push(`  - - ${p}`);
  for (const f of r.fixes.slice(0, 2)) lines.push(`  - fix: ${f}`);
  return lines.join("\n");
};

export const renderReport = (run: RunSummary): string => {
  const out: string[] = [`# Live run: ${run.business}`, "", `Started ${run.startedAt}. Mindcase spend: ${run.spentUsd === null ? "unknown" : `$${run.spentUsd.toFixed(3)}`}.`, ""];

  out.push("## What to publish today", "");
  for (const pick of run.picks) {
    out.push(`### ${pick.label}: ${pick.platform}`, "", `Source: ${pick.url}`, "", `Evidence: ${pick.evidence}`, "", `Why this one: ${pick.why}`, "", pick.body, "");
  }

  out.push("## How each step was judged", "");
  for (const step of run.steps) {
    out.push(`### ${step.title}`, "");
    for (const n of step.notes) out.push(n);
    if (step.notes.length > 0) out.push("");
    const passed = step.reports.filter((r) => r.pass).length;
    if (step.reports.length > 0) out.push(`${passed} of ${step.reports.length} checks passed.`, "");
    for (const r of step.reports) out.push(reportBlock(r));
    out.push("");
  }
  return out.join("\n");
};
