import { collectNowAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PLATFORMS, type Platform } from "@planner/domain";
import { PLATFORM_LABEL, timeAgo } from "@/lib/format";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: "default" | "secondary" | "destructive" | "outline"; help: string }> = {
  ok: { label: "Healthy", tone: "default", help: "Collected fresh posts." },
  needs_login: { label: "Needs login", tone: "destructive", help: "The saved session expired. Import new cookies below." },
  rate_limited: { label: "Rate limited", tone: "secondary", help: "The platform is throttling this server. It retries on the next run." },
  layout_changed: { label: "Layout changed", tone: "destructive", help: "The page changed shape and posts failed validation. A collector update is needed." },
  failed: { label: "Failed", tone: "destructive", help: "See the error. Check the worker logs." },
};

export default async function HealthPage() {
  const runs = await getServices().repositories.runs.latest();
  const byPlatform = new Map<Platform, (typeof runs)[number]>(runs.map((r) => [r.platform, r]));
  const now = new Date();

  return (
    <div className="space-y-14">
      <section className="reveal">
        <p className="eyebrow mb-3">Health</p>
        <h1 className="display mb-8 text-6xl leading-[0.95]">Which platforms are feeding you.</h1>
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
                  <TableCell>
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
                    <form action={collectNowAction}>
                      <input type="hidden" name="platform" value={platform} />
                      <SubmitButton variant="outline" size="xs" pendingLabel="Collecting…">
                        Run now
                      </SubmitButton>
                    </form>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>

      <section className="reveal max-w-2xl space-y-3" style={{ "--i": 2 } as React.CSSProperties}>
        <h2 className="eyebrow">Logging in to X, Instagram, LinkedIn and TikTok</h2>
        <p className="text-sm leading-relaxed">
          Use a separate account for collection so a ban never touches your real ones. Log in once in a browser, export the session as a Playwright
          storage-state file, then copy it into the Scrapling container:
        </p>
        <pre className="bg-card overflow-x-auto rounded-md border p-4 font-mono text-xs">
          {"docker compose cp x.json scrapling-mcp:/app/state/x.json"}
        </pre>
        <p className="text-muted-foreground text-sm">Name the file after the platform: x.json, instagram.json, linkedin.json or tiktok.json. Reddit needs no login.</p>
      </section>
    </div>
  );
}
