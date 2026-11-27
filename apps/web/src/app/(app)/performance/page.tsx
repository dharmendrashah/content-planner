import { PLATFORMS } from "@planner/domain";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { describeLift, formatLabel, liftToMultiple, longDate, PLATFORM_LABEL } from "@/lib/format";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

export default async function PerformancePage() {
  const { repositories } = getServices();
  const [outcomes, arms] = await Promise.all([repositories.learning.recentOutcomes(60), repositories.tasks.armStats()]);

  const latest = new Map<string, (typeof outcomes)[number]>();
  for (const o of outcomes) {
    const existing = latest.get(o.taskId);
    if (!existing || ["1h", "24h", "72h", "7d"].indexOf(o.horizon) > ["1h", "24h", "72h", "7d"].indexOf(existing.horizon)) latest.set(o.taskId, o);
  }
  const rows = [...latest.values()].sort((a, b) => b.date.localeCompare(a.date));
  const max = Math.max(2, ...rows.map((r) => liftToMultiple(r.lift)));

  const tried = arms.filter((a) => a.pulls > 0).sort((a, b) => b.totalReward / b.pulls - a.totalReward / a.pulls);

  return (
    <div className="space-y-16">
      <section className="reveal">
        <p className="eyebrow mb-3">Performance</p>
        <h1 className="display mb-3 text-6xl leading-[0.95]">How your posts did against your usual.</h1>
        <p className="text-muted-foreground mb-8 max-w-xl text-sm">
          1.0x is your median result. Bars past the line beat it. Results stay thin until you have posted a few times on a platform.
        </p>
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">No results yet. They appear one hour after you paste the link to a post.</p>
        ) : (
          <ul className="divide-border divide-y">
            {rows.map((r) => {
              const multiple = liftToMultiple(r.lift);
              return (
                <li key={r.taskId} className="grid grid-cols-[11rem_1fr_9rem] items-center gap-4 py-3 text-sm">
                  <span>
                    {longDate(r.date)}
                    <span className="text-muted-foreground block text-xs">
                      {PLATFORM_LABEL[r.platform]}, {formatLabel(r.format).toLowerCase()}
                    </span>
                  </span>
                  <span className="bg-secondary relative h-2 rounded-sm" role="img" aria-label={describeLift(r.lift)}>
                    <span className="bg-border absolute inset-y-[-4px] w-px" style={{ left: `${(1 / max) * 100}%` }} />
                    <span
                      className={`absolute inset-y-0 left-0 rounded-sm ${multiple >= 1 ? "bg-signal" : "bg-muted-foreground/60"}`}
                      style={{ width: `${Math.min(100, (multiple / max) * 100)}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums">
                    {multiple.toFixed(1)}x <span className="text-muted-foreground font-mono text-xs">{r.horizon}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <h2 className="eyebrow mb-4">What the planner has tried</h2>
        {tried.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing yet. The planner tries each platform and format once before it starts favouring winners.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Platform</TableHead>
                <TableHead>Format</TableHead>
                <TableHead className="text-right">Posts</TableHead>
                <TableHead className="text-right">Average score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tried.map((a) => (
                <TableRow key={`${a.arm.platform}-${a.arm.format}`}>
                  <TableCell>{PLATFORM_LABEL[a.arm.platform]}</TableCell>
                  <TableCell>{formatLabel(a.arm.format)}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.pulls}</TableCell>
                  <TableCell className="text-right tabular-nums">{(a.totalReward / a.pulls).toFixed(2)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="text-muted-foreground mt-3 text-xs">
          Score runs from 0 to 1. 0.5 means average. {PLATFORMS.length * 1} platforms, {arms.length} platform and format pairs in total.
        </p>
      </section>
    </div>
  );
}
