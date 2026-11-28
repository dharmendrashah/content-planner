import Link from "next/link";
import { ArrowUpRight, CircleAlert } from "lucide-react";
import { buildRecreationPrompt } from "@planner/application";
import { PLATFORMS, PlatformSchema, needsSamples } from "@planner/domain";
import { CopyButton } from "@/components/copy-button";
import { History } from "@/components/history";
import { PlatformTabs } from "@/components/platform-tabs";
import { StatCard, StatGrid } from "@/components/stat-card";
import { BuildTaskForm, RecordLinkForm, SkipForm, WriteSamplesForm } from "@/components/task-actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { compactNumber, describeLift, formatLabel, longDate, PLATFORM_LABEL, timeAgo, withArticle } from "@/lib/format";
import { getServices } from "@/lib/services";
import { dayHref, taskState, todayLocal } from "@/lib/task-state";

export const dynamic = "force-dynamic";

const POSTED = ["posted", "measured", "learned"];

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ platform?: string; date?: string }> }) {
  const { repositories } = getServices();
  const today = todayLocal();
  const { platform: requested, date: requestedDate } = await searchParams;
  const viewDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today;
  const isToday = viewDate === today;
  const todays = (await repositories.tasks.listByDate(viewDate)).sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));
  const [history, runs] = await Promise.all([repositories.tasks.listRecent(200), repositories.runs.latest()]);

  const posted = todays.filter((t) => POSTED.includes(t.status)).length;
  const waiting = todays.filter((t) => t.status === "pending").length;
  const newestRun = runs.reduce<Date | null>((latest, r) => (latest && latest > r.finishedAt ? latest : r.finishedAt), null);
  const collected = runs.reduce((sum, r) => sum + r.itemCount, 0);

  const stats = (
    <StatGrid>
      <StatCard label={isToday ? "Tasks today" : "Tasks that day"} value={todays.length} badge={<Badge variant="outline">of {PLATFORMS.length} platforms</Badge>} note={longDate(viewDate)} />
      <StatCard label="Posted" value={posted} badge={<Badge variant="outline">{todays.length > 0 ? Math.round((posted / todays.length) * 100) : 0}%</Badge>} note="Tracked once you paste the link" />
      <StatCard label={isToday ? "Still to do" : "Not posted"} value={waiting} note={waiting === 0 && todays.length > 0 ? "Nothing waiting" : "Pick one and post it"} />
      <StatCard
        label="Last collection"
        value={newestRun ? timeAgo(newestRun, new Date()) : "Never"}
        note={`${compactNumber(collected)} posts in the latest runs`}
      />
    </StatGrid>
  );

  if (todays.length === 0) {
    return (
      <>
        {stats}
        <div className="grid gap-6 @3xl/main:grid-cols-3">
          <Card className="@3xl/main:col-span-2">
            <CardHeader>
              <CardTitle>{isToday ? "No tasks yet" : "Nothing was built this day"}</CardTitle>
              <CardDescription>
                {isToday
                  ? "The worker builds one task per platform at 06:00 and catches up if it was offline. You can also build them now. It needs an approved niche and posts collected in the last day and a half."
                  : "No tasks exist for this date."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isToday ? (
                <BuildTaskForm label={`Build today's ${PLATFORMS.length} tasks`} />
              ) : (
                <Link href="/" className="text-sm font-medium underline underline-offset-4">
                  Back to today
                </Link>
              )}
            </CardContent>
          </Card>
          <History tasks={history} today={today} selectedDate={viewDate} />
        </div>
      </>
    );
  }

  const wanted = PlatformSchema.safeParse(requested);
  const task =
    (wanted.success ? todays.find((t) => t.platform === wanted.data) : undefined) ?? todays.find((t) => t.status === "pending") ?? todays[0];
  if (!task) return null;

  const [source, analysis, outcomes, niche] = await Promise.all([
    repositories.posts.findById(task.sourcePostId),
    repositories.analyses.find(task.sourcePostId),
    repositories.learning.recentOutcomes(60),
    repositories.niche.getApproved(),
  ]);
  const mine = outcomes.filter((o) => o.taskId === task.id);
  const platform = PLATFORM_LABEL[task.platform];
  const { brief } = task;
  const state = taskState(task, today);
  const recreationPrompt =
    source && niche ? buildRecreationPrompt({ niche, source, analysis, brief, platform: task.platform, format: task.format, now: new Date() }) : null;
  const wantsSamples = needsSamples(task.platform, task.format);
  const missing = PLATFORMS.length - todays.length;

  return (
    <>
      {stats}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PlatformTabs tasks={todays} selected={task.platform} today={today} date={viewDate} />
        {missing > 0 && isToday ? <BuildTaskForm label={`Build ${missing} missing`} compact /> : null}
      </div>

      {isToday ? null : (
        <Alert>
          <CircleAlert />
          <AlertTitle>You are looking at {longDate(viewDate)}</AlertTitle>
          <AlertDescription>
            <Link href={dayHref(today, today)} className="underline underline-offset-4">
              Back to today
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 @3xl/main:grid-cols-3">
        <div className="space-y-6 @3xl/main:col-span-2">
          <div className="space-y-3">
            <h2 className="text-2xl font-semibold tracking-tight">
              Make {withArticle(formatLabel(task.format).toLowerCase())} for {platform}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={state.label === "To do" ? "default" : "outline"}>{state.label}</Badge>
              {analysis ? <Badge variant="secondary">{analysis.hookType} hook</Badge> : null}
              {analysis ? <Badge variant="secondary">{analysis.topic}</Badge> : null}
            </div>
          </div>

          {wantsSamples ? (
            <Card>
              <CardHeader>
                <CardTitle>Ready to paste</CardTitle>
                <CardDescription>Each is written from the brief, checked against the rules, then reviewed by a second model.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {brief.samples && brief.samples.length > 0 ? (
                  <>
                    <ul className="space-y-3">
                      {brief.samples.map((sample, i) => (
                        <li key={`${i}-${sample.angle}`} className="space-y-3 rounded-lg border p-4">
                          <div className="flex items-center justify-between gap-3">
                            <Badge variant="secondary">
                              {i + 1} · {sample.angle}
                            </Badge>
                            <CopyButton value={sample.text} />
                          </div>
                          <p className="text-sm leading-relaxed whitespace-pre-wrap">{sample.text}</p>
                          <p className="text-muted-foreground text-xs tabular-nums">{sample.text.length} characters</p>
                        </li>
                      ))}
                    </ul>
                    {task.status === "pending" ? <WriteSamplesForm taskId={task.id} label="Write a fresh set" /> : null}
                  </>
                ) : task.status === "pending" ? (
                  <WriteSamplesForm taskId={task.id} label="Write 4 to 5 sample posts" />
                ) : (
                  <p className="text-muted-foreground text-sm">No sample posts were written for this task.</p>
                )}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardDescription>Open with</CardDescription>
              <CardTitle className="text-xl leading-snug font-semibold">{brief.hook}</CardTitle>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Structure</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
                {brief.structure.map((beat, i) => (
                  <li key={beat.beat} className="flex gap-3 text-sm">
                    <span className="bg-secondary text-secondary-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums">
                      {i + 1}
                    </span>
                    <p className="leading-relaxed">
                      <span className="font-medium">{beat.beat}.</span> <span className="text-muted-foreground">{beat.note}</span>
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Make it yours</CardTitle>
              <CardDescription>What to change so it is not a copy.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-2 pl-5 text-sm">
                {brief.whatToChange.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            </CardContent>
          </Card>

          {brief.script ? (
            <Card>
              <CardHeader>
                <CardTitle>Script</CardTitle>
                <CardAction>
                  <CopyButton value={brief.script} />
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{brief.script}</p>
                {brief.shotList ? (
                  <>
                    <Separator />
                    <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
                      {brief.shotList.map((shot) => (
                        <li key={shot}>{shot}</li>
                      ))}
                    </ol>
                  </>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Caption</CardTitle>
              <CardAction>
                <CopyButton value={brief.caption} />
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="bg-muted/50 rounded-lg border p-4 text-sm leading-relaxed whitespace-pre-wrap">{brief.caption}</p>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-muted-foreground mb-1 text-xs">Post at</dt>
                  <dd className="font-medium">{brief.suggestedPostTime}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground mb-1 text-xs">Watch</dt>
                  <dd className="font-medium">{brief.metricToWatch}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {recreationPrompt ? (
            <Card>
              <Collapsible>
                <CardHeader>
                  <CardTitle>Recreate it with your own AI</CardTitle>
                  <CardDescription>The original post in full, why it worked, your voice and the rules. Paste it into any chat model.</CardDescription>
                  <CardAction className="flex gap-2">
                    <CopyButton value={recreationPrompt} label="Copy prompt" />
                    <CollapsibleTrigger asChild>
                      <button type="button" className="text-muted-foreground hover:text-foreground px-2 text-sm underline underline-offset-4">
                        Read
                      </button>
                    </CollapsibleTrigger>
                  </CardAction>
                </CardHeader>
                <CollapsibleContent>
                  <CardContent className="pt-4">
                    <pre className="bg-muted/50 max-h-[32rem] overflow-auto rounded-lg border p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                      {recreationPrompt}
                    </pre>
                  </CardContent>
                </CollapsibleContent>
              </Collapsible>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-6">
          {task.status === "pending" ? (
            <Card>
              <CardHeader>
                <CardTitle>When it&apos;s live</CardTitle>
                <CardDescription>Paste the link and Daybook tracks the results, or skip it.</CardDescription>
              </CardHeader>
              <CardContent>
                <Tabs defaultValue="track">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="track">Track it</TabsTrigger>
                    <TabsTrigger value="skip">Skip</TabsTrigger>
                  </TabsList>
                  <TabsContent value="track" className="pt-4">
                    <RecordLinkForm taskId={task.id} platformLabel={platform} />
                  </TabsContent>
                  <TabsContent value="skip" className="pt-4">
                    <SkipForm taskId={task.id} />
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          ) : null}

          {task.status !== "pending" && task.status !== "skipped" ? (
            <Card>
              <CardHeader>
                <CardTitle>Results</CardTitle>
              </CardHeader>
              <CardContent>
                {mine.length === 0 ? (
                  <p className="text-muted-foreground text-sm">First check runs one hour after you posted.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {mine.map((o) => (
                      <li key={o.horizon} className="flex justify-between py-2">
                        <Badge variant="outline">{o.horizon}</Badge>
                        <span>{describeLift(o.lift)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}

          {source ? (
            <Card>
              <CardHeader>
                <CardDescription>Inspired by</CardDescription>
                <CardTitle className="text-base">
                  <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                    @{source.authorHandle} on {PLATFORM_LABEL[source.platform]} <ArrowUpRight className="size-4" />
                  </a>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground line-clamp-6 whitespace-pre-wrap">{source.text}</p>
                <div className="flex flex-wrap gap-2">
                  {source.metrics.views !== undefined ? <Badge variant="secondary">{compactNumber(source.metrics.views)} views</Badge> : null}
                  {source.metrics.likes !== undefined ? <Badge variant="secondary">{compactNumber(source.metrics.likes)} likes</Badge> : null}
                  {source.metrics.comments !== undefined ? <Badge variant="secondary">{compactNumber(source.metrics.comments)} comments</Badge> : null}
                </div>
              </CardContent>
            </Card>
          ) : null}

          <History tasks={history} today={today} selectedDate={viewDate} />
        </aside>
      </div>
    </>
  );
}
