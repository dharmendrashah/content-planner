import { ArrowUpRight } from "lucide-react";
import { buildRecreationPrompt } from "@planner/application";
import { PLATFORMS, PlatformSchema, needsSamples } from "@planner/domain";
import Link from "next/link";
import { History } from "@/components/history";
import { dayHref, todayLocal } from "@/lib/task-state";
import { PlatformStrip } from "@/components/platform-strip";
import { CopyButton } from "@/components/copy-button";
import { BuildTaskForm, RecordLinkForm, SkipForm, WriteSamplesForm } from "@/components/task-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { compactNumber, describeLift, formatLabel, longDate, PLATFORM_LABEL, withArticle } from "@/lib/format";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

const STATUS_COPY: Record<string, string> = {
  pending: "Waiting for you",
  posted: "Posted, collecting results",
  measured: "Results are in",
  learned: "Folded into the playbook",
  skipped: "Skipped",
  expired: "Expired",
};

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ platform?: string; date?: string }> }) {
  const { repositories } = getServices();
  const today = todayLocal();
  const { platform: requested, date: requestedDate } = await searchParams;
  const viewDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today;
  const isToday = viewDate === today;
  const todays = (await repositories.tasks.listByDate(viewDate)).sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));
  const history = await repositories.tasks.listRecent(200);

  if (todays.length === 0) {
    return (
      <div className="grid gap-12 lg:grid-cols-[1.4fr_1fr]">
        <section className="reveal">
          <p className="eyebrow mb-3">{longDate(viewDate)}</p>
          <h1 className="display text-6xl leading-[0.95] md:text-7xl">{isToday ? "No tasks yet." : "Nothing was built."}</h1>
          {isToday ? (
            <>
              <p className="text-muted-foreground mt-6 max-w-md">
                The worker builds one task per platform at 06:00, and catches up within minutes if the computer was asleep. You can also build them now. It needs an approved niche and posts collected in the last day and a half.
              </p>
              <div className="mt-8">
                <BuildTaskForm label={`Build today's ${PLATFORMS.length} tasks`} />
              </div>
            </>
          ) : (
            <p className="mt-6">
              <Link href="/" className="hover:text-signal underline underline-offset-4">
                Back to today
              </Link>
            </p>
          )}
        </section>
        <History tasks={history} today={today} selectedDate={viewDate} />
      </div>
    );
  }

  const wanted = PlatformSchema.safeParse(requested);
  const task =
    (wanted.success ? todays.find((t) => t.platform === wanted.data) : undefined) ??
    todays.find((t) => t.status === "pending") ??
    todays[0];
  if (!task) return null;
  const posted = todays.filter((t) => t.status !== "pending" && t.status !== "skipped" && t.status !== "expired").length;

  const [source, analysis, outcomes, niche] = await Promise.all([
    repositories.posts.findById(task.sourcePostId),
    repositories.analyses.find(task.sourcePostId),
    repositories.learning.recentOutcomes(60),
    repositories.niche.getApproved(),
  ]);
  const recreationPrompt =
    source && niche ? buildRecreationPrompt({ niche, source, analysis, brief: task.brief, platform: task.platform, format: task.format, now: new Date() }) : null;
  const wantsSamples = needsSamples(task.platform, task.format);
  const mine = outcomes.filter((o) => o.taskId === task.id);
  const platform = PLATFORM_LABEL[task.platform];
  const { brief } = task;

  const missing = PLATFORMS.length - todays.length;

  return (
    <div className="space-y-12">
      <section className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <p className="eyebrow">
            {longDate(task.date)} · {todays.length} of {PLATFORMS.length} platforms · {posted} posted
          </p>
          {missing > 0 && isToday ? <BuildTaskForm label={`Build ${missing} missing`} compact /> : null}
        </div>
        {isToday ? null : (
          <p className="bg-card rounded-md border px-4 py-3 text-sm">
            You are looking at {longDate(viewDate)}.{" "}
            <Link href={dayHref(today, today)} className="hover:text-signal font-medium underline underline-offset-4">
              Back to today
            </Link>
          </p>
        )}
        <PlatformStrip tasks={todays} selected={task.platform} today={today} date={viewDate} />
      </section>

      <div className="grid gap-12 lg:grid-cols-[1.5fr_1fr]">
      <article className="space-y-12">
        <header className="reveal" style={{ "--i": 0 } as React.CSSProperties}>
          <h1 className="display text-6xl leading-[0.95] md:text-7xl">
            Make {withArticle(formatLabel(task.format).toLowerCase())} for <span className="text-signal italic">{platform}</span>.
          </h1>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Badge variant="outline">{task.status === "pending" && !isToday ? "Not posted" : (STATUS_COPY[task.status] ?? task.status)}</Badge>
            {analysis ? <Badge variant="secondary">{analysis.hookType} hook</Badge> : null}
            {analysis ? <Badge variant="secondary">{analysis.topic}</Badge> : null}
          </div>
        </header>

        {wantsSamples ? (
          <section className="reveal space-y-4" style={{ "--i": 1 } as React.CSSProperties}>
            <h2 className="eyebrow">Ready to paste</h2>
            {brief.samples && brief.samples.length > 0 ? (
              <>
                <ul className="space-y-4">
                  {brief.samples.map((sample, i) => (
                    <li key={`${i}-${sample.angle}`} className="bg-card space-y-3 rounded-md border p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="eyebrow">
                          {i + 1} · {sample.angle}
                        </span>
                        <CopyButton value={sample.text} />
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed">{sample.text}</p>
                      <p className="text-muted-foreground font-mono text-xs">{sample.text.length} characters</p>
                    </li>
                  ))}
                </ul>
                {task.status === "pending" ? <WriteSamplesForm taskId={task.id} label="Write a fresh set" /> : null}
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-muted-foreground text-sm">No sample posts for this task yet. Each is written from the brief, checked against the rules, then reviewed by a second model.</p>
                {task.status === "pending" ? <WriteSamplesForm taskId={task.id} label="Write 4 to 5 sample posts" /> : null}
              </div>
            )}
          </section>
        ) : null}

        <section className="reveal space-y-4" style={{ "--i": 1 } as React.CSSProperties}>
          <h2 className="eyebrow">01 · Open with</h2>
          <blockquote className="display border-signal border-l-2 pl-6 text-4xl leading-tight md:text-5xl">{brief.hook}</blockquote>
        </section>

        <section className="reveal space-y-4" style={{ "--i": 2 } as React.CSSProperties}>
          <h2 className="eyebrow">02 · Structure</h2>
          <ol className="divide-border divide-y">
            {brief.structure.map((beat, i) => (
              <li key={beat.beat} className="grid grid-cols-[2.5rem_1fr] gap-3 py-3">
                <span className="text-muted-foreground font-mono text-xs leading-6">{String(i + 1).padStart(2, "0")}</span>
                <p>
                  <span className="font-medium">{beat.beat}.</span> <span className="text-muted-foreground">{beat.note}</span>
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section className="reveal space-y-4" style={{ "--i": 3 } as React.CSSProperties}>
          <h2 className="eyebrow">03 · Make it yours</h2>
          <ul className="list-disc space-y-2 pl-5">
            {brief.whatToChange.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </section>

        {brief.script ? (
          <section className="reveal space-y-3" style={{ "--i": 4 } as React.CSSProperties}>
            <div className="flex items-center justify-between">
              <h2 className="eyebrow">04 · Script</h2>
              <CopyButton value={brief.script} />
            </div>
            <p className="whitespace-pre-wrap leading-relaxed">{brief.script}</p>
            {brief.shotList ? (
              <ul className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
                {brief.shotList.map((shot) => (
                  <li key={shot}>{shot}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        <section className="reveal space-y-3" style={{ "--i": 5 } as React.CSSProperties}>
          <div className="flex items-center justify-between">
            <h2 className="eyebrow">Caption</h2>
            <CopyButton value={brief.caption} />
          </div>
          <p className="bg-card whitespace-pre-wrap rounded-md border p-4">{brief.caption}</p>
          <dl className="text-muted-foreground grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="eyebrow mb-1">Post at</dt>
              <dd className="text-foreground">{brief.suggestedPostTime}</dd>
            </div>
            <div>
              <dt className="eyebrow mb-1">Watch</dt>
              <dd className="text-foreground">{brief.metricToWatch}</dd>
            </div>
          </dl>
        </section>

        {recreationPrompt ? (
          <section className="reveal space-y-3" style={{ "--i": 6 } as React.CSSProperties}>
            <div className="flex items-center justify-between">
              <h2 className="eyebrow">Recreate it with your own AI</h2>
              <CopyButton value={recreationPrompt} label="Copy prompt" />
            </div>
            <p className="text-muted-foreground text-sm">The original post in full, why it worked, your voice and the rules. Paste it into any chat model.</p>
            <details className="bg-card rounded-md border">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Read the prompt</summary>
              <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap border-t p-4 font-mono text-xs leading-relaxed">{recreationPrompt}</pre>
            </details>
          </section>
        ) : null}
      </article>

      <aside className="space-y-8 lg:sticky lg:top-8 lg:self-start">
        {task.status === "pending" ? (
          <Card className="reveal" style={{ "--i": 2 } as React.CSSProperties}>
            <CardHeader>
              <CardTitle className="display text-2xl font-normal">When it's live</CardTitle>
            </CardHeader>
            <CardContent className="space-y-8">
              <RecordLinkForm taskId={task.id} platformLabel={platform} />
              <div className="rule" />
              <SkipForm taskId={task.id} />
            </CardContent>
          </Card>
        ) : null}

        {task.status !== "pending" && task.status !== "skipped" ? (
          <Card className="reveal">
            <CardHeader>
              <CardTitle className="display text-2xl font-normal">Results</CardTitle>
            </CardHeader>
            <CardContent>
              {mine.length === 0 ? (
                <p className="text-muted-foreground text-sm">First check runs one hour after you posted.</p>
              ) : (
                <ul className="divide-border divide-y text-sm">
                  {mine.map((o) => (
                    <li key={o.horizon} className="flex justify-between py-2">
                      <span className="text-muted-foreground font-mono text-xs">{o.horizon}</span>
                      <span>{describeLift(o.lift)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ) : null}

        {source ? (
          <Card className="reveal" style={{ "--i": 3 } as React.CSSProperties}>
            <CardHeader>
              <CardTitle className="eyebrow">Inspired by</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <a href={source.url} target="_blank" rel="noreferrer" className="hover:text-signal inline-flex items-center gap-1 font-medium">
                @{source.authorHandle} on {PLATFORM_LABEL[source.platform]} <ArrowUpRight className="size-3.5" />
              </a>
              <p className="text-muted-foreground line-clamp-6 whitespace-pre-wrap">{source.text}</p>
              <p className="font-mono text-xs">
                {[
                  source.metrics.views !== undefined ? `${compactNumber(source.metrics.views)} views` : null,
                  source.metrics.likes !== undefined ? `${compactNumber(source.metrics.likes)} likes` : null,
                  source.metrics.comments !== undefined ? `${compactNumber(source.metrics.comments)} comments` : null,
                ]
                  .filter((s) => s !== null)
                  .join(" · ")}
              </p>
            </CardContent>
          </Card>
        ) : null}

        <History tasks={history} today={today} selectedDate={viewDate} />
      </aside>
      </div>
    </div>
  );
}
