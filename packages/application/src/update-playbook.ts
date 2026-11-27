import { z } from "zod";
import { aggregateOutcomes } from "@planner/domain";
import type { Clock, LearningRepository, LlmClient, Playbook, PlaybookRepository } from "./ports";

export const PLAYBOOK_SYSTEM =
  "You maintain a short playbook of what works for one creator. Only state a rule the data supports. Cite the task ids that back each rule. If the data is thin, say so. Write plainly.";

const DraftSchema = z.object({
  rules: z.array(z.object({ rule: z.string().min(1), evidenceTaskIds: z.array(z.string()) })),
});

export interface UpdatePlaybookConfig {
  readonly windowDays: number;
  readonly minOutcomes: number;
  readonly minEvidenceForSupported: number;
}

export const DEFAULT_PLAYBOOK_CONFIG: UpdatePlaybookConfig = {
  windowDays: 60,
  minOutcomes: 3,
  minEvidenceForSupported: 3,
};

export class UpdatePlaybook {
  constructor(
    private readonly deps: {
      readonly learning: LearningRepository;
      readonly playbooks: PlaybookRepository;
      readonly llm: LlmClient;
      readonly clock: Clock;
      readonly config?: UpdatePlaybookConfig;
    },
  ) {}

  async execute(): Promise<Playbook | null> {
    const config = this.deps.config ?? DEFAULT_PLAYBOOK_CONFIG;
    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - config.windowDays * 86_400_000);
    const rows = await this.deps.learning.outcomeRows(since);
    if (rows.length < config.minOutcomes) return null;

    const groups = aggregateOutcomes(rows);
    const known = new Set(rows.map((r) => r.taskId));
    const current = await this.deps.playbooks.getActive();

    const draft = await this.deps.llm.generateObject({
      schema: DraftSchema,
      system: PLAYBOOK_SYSTEM,
      prompt: [
        "Outcomes grouped by platform, format and hook type (lift is log-lift versus this creator's median; 0 is average):",
        ...groups.map(
          (g) =>
            `- ${g.platform} / ${g.format} / ${g.hookType}: ${g.count} posts, mean lift ${g.meanLift.toFixed(2)}, tasks ${g.taskIds.join(", ")}`,
        ),
        current ? `Current playbook:\n${current.content}` : "There is no playbook yet.",
        "Write the rules for the next version. Each rule must cite task ids from the list above.",
      ].join("\n"),
    });

    const rules = draft.rules
      .map((r) => ({ rule: r.rule, evidence: r.evidenceTaskIds.filter((id) => known.has(id)) }))
      .filter((r) => r.evidence.length > 0);
    if (rules.length === 0) return null;

    const content = rules
      .map((r) => {
        const label = r.evidence.length >= config.minEvidenceForSupported ? "supported" : "hypothesis";
        return `- ${r.rule} (${label}; evidence: ${r.evidence.join(", ")})`;
      })
      .join("\n");

    const created = await this.deps.playbooks.createActive(
      content,
      `${since.toISOString().slice(0, 10)}..${now.toISOString().slice(0, 10)}`,
    );
    await this.deps.learning.markLearned([...known]);
    return created;
  }
}
