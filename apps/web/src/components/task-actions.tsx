"use client";

import { useServerAction } from "@/components/action-form";
import { type ActionState, buildTaskAction, recordLinkAction, skipTaskAction, writeSamplesAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const Feedback = ({ state }: { state: ActionState }) =>
  state.error ? (
    <p role="alert" className="text-destructive text-sm whitespace-pre-line">
      {state.error}
    </p>
  ) : state.notice ? (
    <p role="status" className="text-success text-sm whitespace-pre-line">
      {state.notice}
    </p>
  ) : null;

export function RecordLinkForm({ taskId, platformLabel }: { taskId: string; platformLabel: string }) {
  const [state, action] = useServerAction<ActionState>(recordLinkAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="taskId" value={taskId} />
      <div className="space-y-2">
        <Label htmlFor="url">Link to your {platformLabel} post</Label>
        <Input id="url" name="url" type="url" placeholder="https://" required />
      </div>
      <Feedback state={state} />
      <SubmitButton pendingLabel="Reading the post…">Track it</SubmitButton>
    </form>
  );
}

export function SkipForm({ taskId }: { taskId: string }) {
  const [state, action] = useServerAction<ActionState>(skipTaskAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="taskId" value={taskId} />
      <div className="space-y-2">
        <Label htmlFor="reason">Why skip it?</Label>
        <Textarea id="reason" name="reason" rows={2} placeholder="Off-brand, no time, already covered…" />
      </div>
      <Feedback state={state} />
      <SubmitButton variant="outline" pendingLabel="Skipping…">
        Skip today
      </SubmitButton>
    </form>
  );
}

export function BuildTaskForm({ label = "Build today's tasks", compact = false }: { label?: string; compact?: boolean }) {
  const [state, action] = useServerAction<ActionState>(() => buildTaskAction(), {});
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <SubmitButton size={compact ? "sm" : "lg"} variant={compact ? "outline" : "default"} pendingLabel="Writing briefs… a few minutes">
        {label}
      </SubmitButton>
    </form>
  );
}

export function WriteSamplesForm({ taskId, label }: { taskId: string; label: string }) {
  const [state, action] = useServerAction<ActionState>(writeSamplesAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="taskId" value={taskId} />
      <Feedback state={state} />
      <SubmitButton size="sm" variant="outline" pendingLabel="Writing and reviewing… about a minute">
        {label}
      </SubmitButton>
    </form>
  );
}
