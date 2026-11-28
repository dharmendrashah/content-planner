import { useLoaderData } from "react-router";
import { activatePlaybookAction, updatePlaybookAction } from "@/app/actions";
import type { loadPlaybook } from "@/app/data";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { longDate } from "@/lib/format";

export function PlaybookPage() {
  const versions = useLoaderData<Awaited<ReturnType<typeof loadPlaybook>>>();
  const active = versions.find((v) => v.active);

  return (
    <div className="grid gap-6 @3xl/main:grid-cols-3">
      <Card className="@3xl/main:col-span-2">
        <CardHeader>
          <CardTitle>What has worked for you</CardTitle>
          <CardDescription>
            {active
              ? `Version ${active.version}, from posts between ${active.derivedFromRange ?? "unknown dates"}. Every rule cites the tasks behind it.`
              : "Rules learned from your own results."}
          </CardDescription>
          <CardAction>
            <ActionForm action={updatePlaybookAction}>
              <SubmitButton variant="outline" size="sm" pendingLabel="Reading your results…">
                Update from results
              </SubmitButton>
            </ActionForm>
          </CardAction>
        </CardHeader>
        <CardContent>
          {active ? (
            <ul className="space-y-3">
              {active.content.split("\n").map((line) => (
                <li key={line} className="flex items-start justify-between gap-3 rounded-lg border p-4 text-sm leading-relaxed">
                  <span>{line.replace(/^- /, "")}</span>
                  {line.includes("(hypothesis") ? <Badge variant="outline" className="shrink-0">Needs more posts</Badge> : null}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No playbook yet</EmptyTitle>
                <EmptyDescription>The weekly job writes one once at least three of your posts have 72-hour results.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Versions</CardTitle>
        </CardHeader>
        <CardContent>
          {versions.length === 0 ? (
            <p className="text-muted-foreground text-sm">None yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between py-3">
                  <span>
                    <span className="font-medium">Version {v.version}</span>
                    <span className="text-muted-foreground block text-xs">{longDate(v.createdAt.toISOString().slice(0, 10))}</span>
                  </span>
                  {v.active ? (
                    <Badge>Active</Badge>
                  ) : (
                    <ActionForm action={activatePlaybookAction}>
                      <input type="hidden" name="id" value={v.id} />
                      <SubmitButton variant="outline" size="sm" pendingLabel="Restoring…">
                        Restore
                      </SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
