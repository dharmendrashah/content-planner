import Link from "next/link";
import { PLATFORMS, type Platform, type Task } from "@planner/domain";
import { cn } from "@/lib/utils";
import { PLATFORM_LABEL } from "@/lib/format";

const stateOf = (task: Task | undefined): { label: string; dot: string } => {
  if (!task) return { label: "No task", dot: "bg-border" };
  if (task.status === "pending") return { label: "To do", dot: "bg-signal" };
  if (task.status === "skipped" || task.status === "expired") return { label: "Skipped", dot: "bg-muted-foreground/50" };
  return { label: "Posted", dot: "bg-ok" };
};

export function PlatformStrip({ tasks, selected }: { tasks: readonly Task[]; selected: Platform | null }) {
  return (
    <nav aria-label="Platforms" className="reveal -mx-1 flex flex-wrap gap-2">
      {PLATFORMS.map((platform) => {
        const task = tasks.find((t) => t.platform === platform);
        const state = stateOf(task);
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
            href={`/?platform=${platform}`}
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
