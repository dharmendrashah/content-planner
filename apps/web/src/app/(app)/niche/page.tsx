import { ApproveForm, NicheForm } from "@/components/niche-form";
import { toDraft } from "@/lib/niche-draft";
import { Badge } from "@/components/ui/badge";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

export default async function NichePage() {
  const approved = await getServices().repositories.niche.getApproved();
  return (
    <div className="grid gap-14 lg:grid-cols-[1.3fr_1fr]">
      <section className="reveal">
        <p className="eyebrow mb-3">Niche</p>
        <h1 className="display mb-10 text-6xl leading-[0.95]">What you make, and who it is for.</h1>
        {approved ? (
          <details className="mb-14 border-b pb-10">
            <summary className="hover:text-signal cursor-pointer text-sm font-medium">Edit the approved niche</summary>
            <p className="text-muted-foreground mt-3 text-sm">Change a keyword, subreddit or hashtag directly. Saving creates a new version and keeps the old one.</p>
            <ApproveForm draft={toDraft(approved)} heading="Edit and approve." eyebrow="Approved niche" />
          </details>
        ) : null}
        <NicheForm />
      </section>
      <aside className="reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <h2 className="eyebrow mb-4">Approved now</h2>
        {approved ? (
          <div className="space-y-5 text-sm">
            <p className="leading-relaxed">{approved.description}</p>
            <Group title="Keywords" items={approved.keywords} />
            <Group title="Hashtags" items={approved.hashtags.map((h) => `#${h}`)} />
            <Group title="Subreddits" items={approved.subreddits.map((s) => `r/${s}`)} />
            <Group title="Seeds" items={approved.seedAccounts.map((s) => `${s.platform}:${s.handle}`)} />
            <p className="text-muted-foreground">
              <span className="eyebrow mr-2">Audience</span>
              {approved.audience}
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">Nothing approved yet. Collection and daily tasks stay off until you approve a niche.</p>
        )}
      </aside>
    </div>
  );
}

function Group({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="eyebrow mb-2">{title}</p>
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
