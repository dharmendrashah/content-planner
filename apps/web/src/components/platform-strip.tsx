import Link from "next/link";
import { PLATFORMS, type Platform, type Task } from "@planner/domain";
import { cn } from "@/lib/utils";
import { PLATFORM_LABEL } from "@/lib/format";
import { dayHref, taskState } from "@/lib/task-state";

export function PlatformStrip({ tasks, selected, today, date }: { tasks: readonly Task[]; selected: Platform | null; today: string; date: string }) {
  return (
    <nav aria-label="Platforms" className="reveal -mx-1 flex flex-wrap gap-2">
      {PLATFORMS.map((platform) => {
        const task = tasks.find((t) => t.platform === platform);
        const state = taskState(task, today);
        const active = platform === selected;
        const body = (
          <>
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className={cn("size-2 rounded-full", state.dot)} aria-hidden="true" />
              {PLATFORM_LABEL[platform]}
            </span>
            <span className="text-muted-foreground mt-0.5 block text-xs">{state.label}</span>
          </>
        );
        const base = "min-w-[7.5rem] rounded-md border px-3 py-2 text-left transition-colors";
        return task ? (
          <Link
            key={platform}
            href={dayHref(date, today, platform)}
            aria-current={active ? "page" : undefined}
            className={cn(base, active ? "border-foreground bg-card" : "hover:border-foreground/40")}
          >
            {body}
          </Link>
        ) : (
          <div key={platform} className={cn(base, "border-dashed opacity-60")}>
            {body}
          </div>
        );
      })}
    </nav>
  );
}
