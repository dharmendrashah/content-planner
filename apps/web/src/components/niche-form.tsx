"use client";

import { useActionState } from "react";
import {
  type ActionState,
  type NicheDraftState,
  approveNicheAction,
  expandNicheAction,
} from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { NicheDraft } from "@/lib/niche-draft";

const Message = ({ state }: { state: ActionState }) =>
  state.error ? (
    <p role="alert" className="text-destructive text-sm">
      {state.error}
    </p>
  ) : state.notice ? (
    <p role="status" className="text-ok text-sm">
      {state.notice}
    </p>
  ) : null;

export function NicheForm() {
  const [draftState, expand] = useActionState<NicheDraftState, FormData>(expandNicheAction, {});
  const draft = draftState.draft;

  return (
    <div className="space-y-14">
      <form action={expand} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="description">What do you make content about, and for whom?</Label>
          <Textarea
            id="description"
            name="description"
            rows={4}
            required
            placeholder="I help solo founders ship AI features without a team. Audience: first-time founders building SaaS."
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="seeds">Accounts to learn from, one per line</Label>
          <Textarea id="seeds" name="seeds" rows={4} placeholder={"x:levelsio\nlinkedin:justinwelsh\ninstagram:..."} className="font-mono text-sm" />
          <p className="text-muted-foreground text-xs">Format is platform:handle. Include your own handles too.</p>
        </div>
        <Message state={draftState} />
        <SubmitButton pendingLabel="Reading your niche…">Expand with AI</SubmitButton>
      </form>

      {draft ? <ApproveForm draft={draft} heading="Check what the AI understood." eyebrow="Draft" /> : null}
    </div>
  );
}

function Field({ label, name, defaultValue }: { label: string; name: string; defaultValue: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Textarea id={name} name={name} rows={8} defaultValue={defaultValue} className="font-mono text-sm" />
    </div>
  );
}

export function ApproveForm({ draft, heading, eyebrow }: { draft: NicheDraft; heading: string; eyebrow: string }) {
  const [approveState, approve] = useActionState<ActionState, FormData>(approveNicheAction, {});
  return (
    <form action={approve} className="space-y-6 border-t pt-10">
      <div>
        <p className="eyebrow mb-2">{eyebrow}</p>
        <h2 className="display text-3xl">{heading}</h2>
        <p className="text-muted-foreground mt-2 text-sm">Edit anything. One item per line.</p>
      </div>
      <input type="hidden" name="description" value={draft.description} />
      <input type="hidden" name="seedAccounts" value={draft.seedAccounts} />
      <div className="grid gap-6 md:grid-cols-3">
        <Field label="Keywords" name="keywords" defaultValue={draft.keywords} />
        <Field label="Hashtags" name="hashtags" defaultValue={draft.hashtags} />
        <Field label="Subreddits" name="subreddits" defaultValue={draft.subreddits} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="audience">Audience</Label>
        <Input id="audience" name="audience" defaultValue={draft.audience} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="voiceNotes">Your voice</Label>
        <Textarea id="voiceNotes" name="voiceNotes" rows={3} defaultValue={draft.voiceNotes} />
      </div>
      <Message state={approveState} />
      <SubmitButton size="lg" pendingLabel="Saving…">
        Approve this niche
      </SubmitButton>
    </form>
  );
}
