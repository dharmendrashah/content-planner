import { useLoaderData } from "react-router";
import { collectNowAction } from "@/app/actions";
import type { loadHealth } from "@/app/data";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Info } from "lucide-react";
import { StatCard, StatGrid } from "@/components/stat-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PLATFORMS, type Platform } from "@planner/domain";
import { PLATFORM_LABEL, timeAgo } from "@/lib/format";

const STATUS: Record<string, { label: string; tone: "default" | "secondary" | "destructive" | "outline"; help: string }> = {
  ok: { label: "Healthy", tone: "default", help: "Collected fresh posts." },
  needs_login: { label: "Needs login", tone: "destructive", help: "The saved session expired. Import new cookies below." },
  rate_limited: { label: "Rate limited", tone: "secondary", help: "The platform is throttling this server. It retries on the next run." },
  layout_changed: { label: "Layout changed", tone: "destructive", help: "The page changed shape and posts failed validation. A collector update is needed." },
  failed: { label: "Failed", tone: "destructive", help: "See the error. Check the worker logs." },
  budget_reached: { label: "Budget reached", tone: "secondary", help: "Skipped to stay within the daily Mindcase budget. It collects again when the last 24 hours drop below it." },
};

export function HealthPage() {
  const { runs, spentInr, budgetInr } = useLoaderData<Awaited<ReturnType<typeof loadHealth>>>();
  const byPlatform = new Map<Platform, (typeof runs)[number]>(runs.map((r) => [r.platform, r]));
  const now = new Date();

  const healthy = PLATFORMS.filter((p) => byPlatform.get(p)?.status === "ok").length;
  const posts = runs.reduce((sum, r) => sum + r.itemCount, 0);
  const newest = runs.reduce<Date | null>((latest, r) => (latest && latest > r.finishedAt ? latest : r.finishedAt), null);

  return (
    <>
      <StatGrid>
        <StatCard label="Healthy platforms" value={`${healthy} of ${PLATFORMS.length}`} />
        <StatCard label="Posts in the latest runs" value={posts} />
        <StatCard
          label="Spent, last 24 hours"
          value={`₹${spentInr.toFixed(2)}`}
          badge={<Badge variant={spentInr >= budgetInr ? "destructive" : "outline"}>of ₹{budgetInr}</Badge>}
          note="Estimated from records collected"
        />
        <StatCard label="Last run" value={newest ? timeAgo(newest, now) : "Never"} />
      </StatGrid>

      <Card>
        <CardHeader>
          <CardTitle>Which platforms are feeding you</CardTitle>
          <CardDescription>The latest collection run for each platform. Run one by hand if it looks stale.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Platform</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead className="text-right">Posts</TableHead>
                <TableHead className="text-right">Rejected</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {PLATFORMS.map((platform) => {
                const run = byPlatform.get(platform);
                const status = run ? STATUS[run.status] : undefined;
                return (
                  <TableRow key={platform}>
                    <TableCell className="font-medium">{PLATFORM_LABEL[platform]}</TableCell>
                    <TableCell className="whitespace-normal">
                      {status ? (
                        <div>
                          <Badge variant={status.tone}>{status.label}</Badge>
                          <p className="text-muted-foreground mt-1 max-w-sm text-xs">{run?.error ?? status.help}</p>
                        </div>
                      ) : (
                        <span className="text-muted-foreground text-sm">Never run</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{run ? timeAgo(run.finishedAt, now) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{run?.itemCount ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{run?.invalidCount ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <ActionForm action={collectNowAction}>
                        <input type="hidden" name="platform" value={platform} />
                        <SubmitButton variant="outline" size="sm" pendingLabel="Collecting…">
                          Run now
                        </SubmitButton>
                      </ActionForm>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Alert>
        <Info />
        <AlertTitle>Logging in to X, Instagram, LinkedIn and TikTok</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>
            Only needed when collecting with Scrapling instead of Mindcase. Use a separate account so a ban never touches your real ones. Log in once in a
            browser, export the session as a Playwright storage-state file, then copy it into the Scrapling container:
          </p>
          <pre className="bg-muted overflow-x-auto rounded-md border p-3 font-mono text-xs">{"docker compose cp x.json scrapling-mcp:/app/state/x.json"}</pre>
          <p>Name the file after the platform: x.json, instagram.json, linkedin.json or tiktok.json. Reddit needs no login.</p>
        </AlertDescription>
      </Alert>
    </>
  );
}
