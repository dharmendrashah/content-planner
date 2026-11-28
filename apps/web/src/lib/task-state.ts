import type { Task } from "@planner/domain";

export interface TaskState {
  readonly label: string;
  readonly dot: string;
}

/** What a task looks like to the person: a pending task from an earlier day was never posted. */
export const taskState = (task: Pick<Task, "status" | "date"> | undefined, today: string): TaskState => {
  if (!task) return { label: "No task", dot: "bg-border" };
  switch (task.status) {
    case "pending":
      return task.date < today ? { label: "Not posted", dot: "bg-muted-foreground/50" } : { label: "To do", dot: "bg-amber-500" };
    case "skipped":
    case "expired":
      return { label: "Skipped", dot: "bg-muted-foreground/50" };
    case "posted":
      return { label: "Posted", dot: "bg-success" };
    case "measured":
      return { label: "Results in", dot: "bg-success" };
    case "learned":
      return { label: "Learned", dot: "bg-success" };
  }
};

export const todayLocal = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: process.env["SCHEDULE_TZ"] ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const dayHref = (date: string, today: string, platform?: string): string => {
  const query = new URLSearchParams();
  if (date !== today) query.set("date", date);
  if (platform) query.set("platform", platform);
  const text = query.toString();
  return text ? `/?${text}` : "/";
};
