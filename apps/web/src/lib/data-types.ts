import type { Platform, Task } from "@planner/domain";

/** The parts of a collected post the Today page shows. It leaves out the embedding, which is large. */
export interface SourceView {
  readonly url: string;
  readonly platform: Platform;
  readonly authorHandle: string;
  readonly text: string;
  readonly metrics: { readonly views?: number; readonly likes?: number; readonly comments?: number };
}

export interface SelectedTask {
  readonly task: Task;
  readonly source: SourceView | null;
  readonly analysis: { readonly hookType: string; readonly topic: string } | null;
  readonly results: readonly { readonly horizon: string; readonly lift: number }[];
  readonly recreationPrompt: string | null;
}

export interface TodayData {
  readonly today: string;
  readonly viewDate: string;
  readonly tasks: readonly Task[];
  readonly history: readonly Task[];
  readonly newestRun: Date | null;
  readonly collected: number;
  readonly selected: SelectedTask | null;
}
