import { Link } from "react-router";
import { PLATFORMS, type Platform, type Task } from "@planner/domain";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PLATFORM_LABEL } from "@/lib/format";
import { dayHref, taskState } from "@/lib/task-state";
import { cn } from "@/lib/utils";

export function PlatformTabs({ tasks, selected, today, date }: { tasks: readonly Task[]; selected: Platform; today: string; date: string }) {
  return (
    <Tabs value={selected} className="w-full">
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-fit">
        {PLATFORMS.map((platform) => {
          const task = tasks.find((t) => t.platform === platform);
          if (!task) {
            return (
              <TabsTrigger key={platform} value={platform} disabled className="gap-2">
                <span className="bg-border size-2 rounded-full" aria-hidden="true" />
                {PLATFORM_LABEL[platform]}
              </TabsTrigger>
            );
          }
          const state = taskState(task, today);
          return (
            <TabsTrigger key={platform} value={platform} asChild>
              <Link to={dayHref(date, today, platform)} className="gap-2">
                <span className={cn("size-2 rounded-full", state.dot)} aria-hidden="true" />
                {PLATFORM_LABEL[platform]}
                <span className="text-muted-foreground hidden text-xs font-normal sm:inline">{state.label}</span>
              </Link>
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
