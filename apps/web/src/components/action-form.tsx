"use client";

import { type ReactNode, useActionState } from "react";
import { useRevalidator } from "react-router";

/** useActionState for a server action, which also reloads the current page's data once the action finishes. */
export function useServerAction<State, Payload = FormData>(action: (prev: Awaited<State>, payload: Payload) => State | Promise<State>, initial: Awaited<State>) {
  const revalidator = useRevalidator();
  return useActionState(async (prev: Awaited<State>, payload: Payload) => {
    const next = await action(prev, payload);
    await revalidator.revalidate();
    return next;
  }, initial);
}

/** A form that runs a server action, then reloads the current page's data. */
export function ActionForm({ action, className, children }: { action: (data: FormData) => Promise<void>; className?: string; children: ReactNode }) {
  const revalidator = useRevalidator();
  return (
    <form
      {...(className ? { className } : {})}
      action={async (data) => {
        await action(data);
        await revalidator.revalidate();
      }}
    >
      {children}
    </form>
  );
}
