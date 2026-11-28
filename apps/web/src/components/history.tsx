import Link from "next/link";
import { PLATFORMS, type Task } from "@planner/domain";
import { cn } from "@/lib/utils";
import { longDate, PLATFORM_LABEL } from "@/lib/format";
import { dayHref, taskState } from "@/lib/task-state";

const DAYS_SHOWN = 14;

const summary = (tasks: readonly Task[], today: string): string => {
  const posted = tasks.filter((t) => ["posted", "measured", "learned"].includes(t.status)).length;
  const waiting = tasks.filter((t) => t.status === "pending").length;
  const parts = [`${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`, `${posted} posted`];
  if (waiting > 0) parts.push(`${waiting} ${tasks[0] && tasks[0].date < today ? "not posted" : "to do"}`);
  return parts.join(" · ");
};

export function History({ tasks, today, selectedDate }: { tasks: readonly Task[]; today: string; selectedDate: string }) {
  const byDate = new Map<string, Task[]>();
  for (const task of tasks) byDate.set(task.date, [...(byDate.get(task.date) ?? []), task]);
  const days = [...byDate.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, DAYS_SHOWN);
  if (days.length === 0) return null;

  return (
    <section className="reveal" style={{ "--i": 4 } as React.CSSProperties}>
      <h2 className="eyebrow mb-3">Previous days</h2>
      <ul className="divide-border divide-y text-sm">
        {days.map(([date, dayTasks]) => {
          const active = date === selectedDate;
          return (
            <li key={date}>
              <Link
                href={dayHref(date, today)}
                aria-current={active ? "date" : undefined}
                className={cn("hover:bg-card/70 -mx-2 block rounded-md px-2 py-3 transition-colors", active && "bg-card")}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{date === today ? "Today" : longDate(date)}</span>
                  <span className="text-muted-foreground text-xs">{summary(dayTasks, today)}</span>
                </span>
                <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                  {PLATFORMS.flatMap((platform) => {
                    const task = dayTasks.find((t) => t.platform === platform);
                    if (!task) return [];
                    const state = taskState(task, today);
                    return [
                      <span key={platform} className="text-muted-foreground flex items-center gap-1.5 text-xs" title={state.label}>
                        <span className={cn("size-1.5 rounded-full", state.dot)} aria-hidden="true" />
                        {PLATFORM_LABEL[platform]} <span className="text-foreground/70">{state.label}</span>
                      </span>,
                    ];
                  })}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
