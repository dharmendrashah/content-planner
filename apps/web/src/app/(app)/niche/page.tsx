import { ApproveForm, NicheForm } from "@/components/niche-form";
import { toDraft } from "@/lib/niche-draft";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { ChevronsUpDown } from "lucide-react";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

export default async function NichePage() {
  const approved = await getServices().repositories.niche.getApproved();
  return (
    <div className="grid gap-6 @3xl/main:grid-cols-3">
      <div className="space-y-6 @3xl/main:col-span-2">
        {approved ? (
          <Card>
            <Collapsible>
              <CardHeader>
                <CardTitle>Edit the approved niche</CardTitle>
                <CardDescription>Change a keyword, subreddit or hashtag directly. Saving creates a new version and keeps the old one.</CardDescription>
                <div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
                  <CollapsibleTrigger asChild>
                    <Button variant="outline" size="sm">
                      Edit <ChevronsUpDown />
                    </Button>
                  </CollapsibleTrigger>
                </div>
              </CardHeader>
              <CollapsibleContent>
                <CardContent className="pt-6">
                  <ApproveForm draft={toDraft(approved)} heading="Edit and approve" description="Edit anything. One item per line." />
                </CardContent>
              </CollapsibleContent>
            </Collapsible>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{approved ? "Start from a new description" : "Describe your niche"}</CardTitle>
            <CardDescription>The AI expands it into keywords, hashtags and subreddits. You check them before anything is collected.</CardDescription>
          </CardHeader>
          <CardContent>
            <NicheForm />
          </CardContent>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Approved now</CardTitle>
        </CardHeader>
        <CardContent>
          {approved ? (
            <div className="space-y-5 text-sm">
              <p className="leading-relaxed">{approved.description}</p>
              <Group title="Keywords" items={approved.keywords} />
              <Group title="Hashtags" items={approved.hashtags.map((h) => `#${h}`)} />
              <Group title="Subreddits" items={approved.subreddits.map((s) => `r/${s}`)} />
              <Group title="Seeds" items={approved.seedAccounts.map((s) => `${s.platform}:${s.handle}`)} />
              <div>
                <p className="text-muted-foreground mb-1 text-xs font-medium">Audience</p>
                <p>{approved.audience}</p>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">Nothing approved yet. Collection and daily tasks stay off until you approve a niche.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Group({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-muted-foreground mb-2 text-xs font-medium">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <Badge key={item} variant="secondary">
            {item}
          </Badge>
        ))}
      </div>
    </div>
  );
}
