import { Link } from "react-router";
import { PLATFORMS, type Task } from "@planner/domain";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { longDate, PLATFORM_LABEL } from "@/lib/format";
import { dayHref, taskState } from "@/lib/task-state";
import { cn } from "@/lib/utils";

const DAYS_SHOWN = 14;
const POSTED = ["posted", "measured", "learned"];

export function History({ tasks, today, selectedDate }: { tasks: readonly Task[]; today: string; selectedDate: string }) {
  const byDate = new Map<string, Task[]>();
  for (const task of tasks) byDate.set(task.date, [...(byDate.get(task.date) ?? []), task]);
  const days = [...byDate.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, DAYS_SHOWN);
  if (days.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Previous days</CardTitle>
        <CardDescription>Open a day to see its tasks and what happened.</CardDescription>
      </CardHeader>
      <CardContent className="px-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Posted</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {days.map(([date, dayTasks]) => {
              const posted = dayTasks.filter((t) => POSTED.includes(t.status)).length;
              return (
                <TableRow key={date} data-state={date === selectedDate ? "selected" : undefined}>
                  <TableCell className="whitespace-normal">
                    <Link to={dayHref(date, today)} className="block font-medium hover:underline" aria-current={date === selectedDate ? "date" : undefined}>
                      {date === today ? "Today" : longDate(date)}
                    </Link>
                    <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                      {PLATFORMS.flatMap((platform) => {
                        const task = dayTasks.find((t) => t.platform === platform);
                        if (!task) return [];
                        const state = taskState(task, today);
                        return [
                          <span key={platform} className="text-muted-foreground flex items-center gap-1.5 text-xs" title={state.label}>
                            <span className={cn("size-1.5 rounded-full", state.dot)} aria-hidden="true" />
                            {PLATFORM_LABEL[platform]}
                          </span>,
                        ];
                      })}
                    </span>
                  </TableCell>
                  <TableCell className="text-right align-top">
                    <Badge variant={posted > 0 ? "secondary" : "outline"} className="tabular-nums">
                      {posted}/{dayTasks.length}
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
