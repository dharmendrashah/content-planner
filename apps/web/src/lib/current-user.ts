import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@planner/domain";
import type { UserServices } from "@planner/infrastructure";
import { SESSION_COOKIE, readSessionToken } from "@/lib/auth";
import { getWebEnv } from "@/lib/env";
import { getServices } from "@/lib/services";

export interface Session {
  readonly user: User;
  readonly services: UserServices;
}

/** The signed-in user, loaded fresh so a suspended account stops working at once. Null when nobody valid is signed in. */
export const findSession = cache(async (): Promise<Session | null> => {
  const store = await cookies();
  const id = await readSessionToken(store.get(SESSION_COOKIE)?.value, getWebEnv().SESSION_SECRET, Date.now());
  if (!id) return null;
  const root = getServices();
  const user = await root.users.findById(id);
  if (!user || user.status !== "active") return null;
  return { user, services: root.forUser(user) };
});

/** For server functions and pages: sends anyone not signed in to the sign-in page. */
export const requireSession = async (): Promise<Session> => (await findSession()) ?? redirect("/login");

export const requireAdmin = async (): Promise<Session> => {
  const session = await requireSession();
  if (session.user.role !== "admin") redirect("/");
  return session;
};
