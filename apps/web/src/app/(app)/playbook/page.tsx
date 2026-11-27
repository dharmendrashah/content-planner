import { activatePlaybookAction, updatePlaybookAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { longDate } from "@/lib/format";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

export default async function PlaybookPage() {
  const versions = await getServices().repositories.playbooks.listVersions(12);
  const active = versions.find((v) => v.active);

  return (
    <div className="grid gap-14 lg:grid-cols-[1.5fr_1fr]">
      <section className="reveal">
        <p className="eyebrow mb-3">Playbook</p>
        <h1 className="display mb-8 text-6xl leading-[0.95]">What has worked for you.</h1>
        {active ? (
          <div className="space-y-4">
            <ul className="space-y-3">
              {active.content.split("\n").map((line) => {
                const hypothesis = line.includes("(hypothesis");
                return (
                  <li key={line} className="bg-card rounded-md border p-4 text-sm leading-relaxed">
                    {line.replace(/^- /, "")}
                    {hypothesis ? <Badge variant="outline" className="ml-2">Needs more posts</Badge> : null}
                  </li>
                );
              })}
            </ul>
            <p className="text-muted-foreground text-xs">
              Version {active.version}, from posts between {active.derivedFromRange ?? "unknown dates"}. Every rule cites the tasks behind it.
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground max-w-md text-sm">
            No playbook yet. The weekly job writes one once at least three of your posts have 72-hour results.
          </p>
        )}
        <form action={updatePlaybookAction} className="mt-8">
          <SubmitButton variant="outline" pendingLabel="Reading your results…">
            Update from results now
          </SubmitButton>
        </form>
      </section>

      <aside className="reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <h2 className="eyebrow mb-4">Versions</h2>
        {versions.length === 0 ? (
          <p className="text-muted-foreground text-sm">None yet.</p>
        ) : (
          <ul className="divide-border divide-y text-sm">
            {versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between py-3">
                <span>
                  Version {v.version}
                  <span className="text-muted-foreground block text-xs">{longDate(v.createdAt.toISOString().slice(0, 10))}</span>
                </span>
                {v.active ? (
                  <Badge>Active</Badge>
                ) : (
                  <form action={activatePlaybookAction}>
                    <input type="hidden" name="id" value={v.id} />
                    <SubmitButton variant="outline" size="xs" pendingLabel="Restoring…">
                      Restore
                    </SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
