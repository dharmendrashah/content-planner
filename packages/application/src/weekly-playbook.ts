import { localMinutes, localWeekday } from "@planner/domain";
import type { Clock, Playbook, PlaybookRepository } from "./ports";

export interface WeeklyPlaybookDeps {
  readonly playbooks: Pick<PlaybookRepository, "listVersions">;
  readonly update: { execute(): Promise<Playbook | null> };
  readonly clock: Clock;
  readonly timezone: string;
  /** Local time on Sunday the playbook is due, in minutes after midnight. */
  readonly atMinutes?: number;
}

const SIX_DAYS_MS = 6 * 86_400_000;

/** Rewrites the playbook once a week, on Sunday after the due time, if this week's has not been written yet. */
export class WeeklyPlaybook {
  constructor(private readonly deps: WeeklyPlaybookDeps) {}

  async execute(): Promise<boolean> {
    const { clock, timezone } = this.deps;
    const now = clock.now();
    if (localWeekday(now, timezone) !== 0 || localMinutes(now, timezone) < (this.deps.atMinutes ?? 420)) return false;
    const [latest] = await this.deps.playbooks.listVersions(1);
    if (latest && now.getTime() - latest.createdAt.getTime() < SIX_DAYS_MS) return false;
    await this.deps.update.execute();
    return true;
  }
}
