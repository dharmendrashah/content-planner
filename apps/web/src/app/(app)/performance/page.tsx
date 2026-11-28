import { PLATFORMS } from "@planner/domain";
import { LiftChart } from "@/components/lift-chart";
import { StatCard, StatGrid } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { describeLift, formatLabel, liftToMultiple, longDate, PLATFORM_LABEL } from "@/lib/format";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

const HORIZONS = ["1h", "24h", "72h", "7d"];

export default async function PerformancePage() {
  const { repositories } = getServices();
  const [outcomes, arms] = await Promise.all([repositories.learning.recentOutcomes(60), repositories.tasks.armStats()]);

  const latest = new Map<string, (typeof outcomes)[number]>();
  for (const o of outcomes) {
    const existing = latest.get(o.taskId);
    if (!existing || HORIZONS.indexOf(o.horizon) > HORIZONS.indexOf(existing.horizon)) latest.set(o.taskId, o);
  }
  const rows = [...latest.values()].sort((a, b) => b.date.localeCompare(a.date));
  const multiples = rows.map((r) => liftToMultiple(r.lift));
  const average = multiples.length > 0 ? multiples.reduce((a, b) => a + b, 0) / multiples.length : null;
  const best = rows.reduce<(typeof rows)[number] | null>((top, r) => (top && liftToMultiple(top.lift) >= liftToMultiple(r.lift) ? top : r), null);
  const beating = multiples.filter((m) => m >= 1).length;

  const chart = [...rows]
    .reverse()
    .slice(-30)
    .map((r) => ({ label: r.date.slice(5), detail: `${PLATFORM_LABEL[r.platform]}, ${formatLabel(r.format).toLowerCase()}`, multiple: liftToMultiple(r.lift) }));

  const tried = arms.filter((a) => a.pulls > 0).sort((a, b) => b.totalReward / b.pulls - a.totalReward / a.pulls);

  return (
    <>
      <StatGrid>
        <StatCard label="Posts with results" value={rows.length} note="Results start one hour after you paste a link" />
        <StatCard label="Average versus usual" value={average === null ? "—" : `${average.toFixed(1)}x`} note="1.0x is your median result" />
        <StatCard label="Beat your usual" value={rows.length === 0 ? "—" : `${beating} of ${rows.length}`} />
        <StatCard label="Best so far" value={best ? `${liftToMultiple(best.lift).toFixed(1)}x` : "—"} note={best ? `${PLATFORM_LABEL[best.platform]}, ${longDate(best.date)}` : undefined} />
      </StatGrid>

      <Card>
        <CardHeader>
          <CardTitle>How your posts did against your usual</CardTitle>
          <CardDescription>Bars past the dashed line beat your median. Results stay thin until you have posted a few times on a platform.</CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No results yet</EmptyTitle>
                <EmptyDescription>They appear one hour after you paste the link to a post.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <LiftChart data={chart} />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 @3xl/main:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Results</CardTitle>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nothing measured yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Post</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead className="text-right">Check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.taskId}>
                      <TableCell>
                        <span className="font-medium">{longDate(r.date)}</span>
                        <span className="text-muted-foreground block text-xs">
                          {PLATFORM_LABEL[r.platform]}, {formatLabel(r.format).toLowerCase()}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="tabular-nums">{liftToMultiple(r.lift).toFixed(1)}x</span>
                        <span className="text-muted-foreground block text-xs">{describeLift(r.lift)}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant="outline">{r.horizon}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What the planner has tried</CardTitle>
            <CardDescription>It tries each platform and format once before it starts favouring winners.</CardDescription>
          </CardHeader>
          <CardContent>
            {tried.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nothing yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Platform</TableHead>
                    <TableHead>Format</TableHead>
                    <TableHead className="text-right">Posts</TableHead>
                    <TableHead className="text-right">Score</TableHead>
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
              Score runs from 0 to 1, and 0.5 is average. {PLATFORMS.length} platforms, {arms.length} platform and format pairs in total.
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
