"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ApiTokenLimitError,
  InvalidTokenNameError,
  InvalidPostUrlError,
  InvalidTaskStateError,
  NoApprovedNicheError,
  NoHealthyPlatformError,
  TaskNotFoundError,
  BriefTooCloseError,
} from "@planner/application";
import { NicheProfileSchema, PLATFORMS, PlatformSchema, USER_STATUSES, type Platform } from "@planner/domain";
import { z } from "zod";
import { ID_TOKEN_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { requireAdmin, requireSession } from "@/lib/current-user";
import { getWebEnv, oidcConfig } from "@/lib/env";
import { toDraft, toList, type NicheDraft } from "@/lib/niche-draft";
import { getServices } from "@/lib/services";

const UserStatusSchema = z.enum(USER_STATUSES);

export interface ActionState {
  readonly error?: string;
  readonly notice?: string;
}

const PLATFORM_LABELS: Readonly<Record<Platform, string>> = {
  linkedin: "LinkedIn",
  x: "X",
  reddit: "Reddit",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  threads: "Threads",
};

const KNOWN_ERRORS = [
  ApiTokenLimitError,
  InvalidTokenNameError,
  InvalidPostUrlError,
  InvalidTaskStateError,
  NoApprovedNicheError,
  NoHealthyPlatformError,
  TaskNotFoundError,
  BriefTooCloseError,
];

const messageOf = (error: unknown): string => {
  if (KNOWN_ERRORS.some((E) => error instanceof E) && error instanceof Error) return error.message;
  console.error(error);
  return "Something went wrong on the server. Check the worker and web logs.";
};

const text = (data: FormData, key: string): string => {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
};

/** Ends our session and Authentik's, so signing in again asks who you are. */
export async function logoutAction(): Promise<void> {
  const store = await cookies();
  const idToken = store.get(ID_TOKEN_COOKIE)?.value;
  store.delete(SESSION_COOKIE);
  store.delete(ID_TOKEN_COOKIE);
  const env = getWebEnv();
  // Authentik serves this at a fixed place under the issuer, so there is no need to look it up and risk it being slow.
  const url = new URL("end-session/", oidcConfig(env).issuer);
  // It only sends the person back here when it is told which session this is.
  if (idToken) {
    url.searchParams.set("id_token_hint", idToken);
    url.searchParams.set("post_logout_redirect_uri", new URL("/login", env.PUBLIC_URL).toString());
  }
  redirect(url.toString());
}

export async function buildTaskAction(): Promise<ActionState> {
  const { services } = await requireSession();
  try {
    const result = await services.buildDailyTask.execute();
    revalidatePath("/");
    const skipped = result.skipped.map((s) => `${PLATFORM_LABELS[s.platform]}: ${s.reason}`);
    return {
      notice: [`${result.tasks.length} of ${PLATFORMS.length} platforms have a task today.`, ...(skipped.length > 0 ? ["Skipped:", ...skipped] : [])].join("\n"),
    };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function writeSamplesAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const { services } = await requireSession();
  try {
    const result = await services.generateSamples.execute({ taskId: text(data, "taskId") });
    revalidatePath("/");
    if (result.samples.length === 0) return { error: "No draft passed the checks this time. Try again." };
    return { notice: result.passed ? `${result.samples.length} posts ready.` : `${result.samples.length} posts ready. The reviewer still had notes on this set, so read them before posting.` };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function recordLinkAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const { services } = await requireSession();
  try {
    await services.recordPostedLink.execute({ taskId: text(data, "taskId"), url: text(data, "url") });
    revalidatePath("/");
    return { notice: "Tracking started. Results appear after 1 day and after 3 days." };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function skipTaskAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const { services } = await requireSession();
  try {
    await services.skipTask.execute({ taskId: text(data, "taskId"), reason: text(data, "reason") });
    revalidatePath("/");
    return { notice: "Skipped. Tomorrow gets a new task." };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export interface NicheDraftState extends ActionState {
  readonly draft?: NicheDraft;
}

export async function expandNicheAction(_prev: NicheDraftState, data: FormData): Promise<NicheDraftState> {
  const { services } = await requireSession();
  const description = text(data, "description");
  if (description.length < 10) return { error: "Describe your niche in at least a sentence." };

  const seeds = text(data, "seeds")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [platform, ...rest] = line.split(":");
      const parsed = PlatformSchema.safeParse(platform?.trim().toLowerCase());
      return parsed.success && rest.length > 0 ? { platform: parsed.data, handle: rest.join(":").trim().replace(/^@/, "") } : null;
    });
  if (seeds.some((s) => s === null)) {
    return { error: `Write each seed as platform:handle, with platform one of ${PLATFORMS.join(", ")}.` };
  }

  try {
    const profile = await services.expandNiche.execute({
      description,
      seedAccounts: seeds.filter((s): s is { platform: Platform; handle: string } => s !== null),
    });
    return { draft: toDraft(profile) };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function approveNicheAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const { services } = await requireSession();
  const seedAccounts = text(data, "seedAccounts")
    .split(/\r?\n/)
    .filter((l) => l.includes(":"))
    .map((l) => {
      const [platform, ...rest] = l.split(":");
      return { platform: platform?.trim(), handle: rest.join(":").trim().replace(/^@/, "") };
    });
  const parsed = NicheProfileSchema.safeParse({
    description: text(data, "description"),
    keywords: toList(text(data, "keywords")),
    hashtags: toList(text(data, "hashtags")),
    subreddits: toList(text(data, "subreddits")),
    seedAccounts,
    audience: text(data, "audience"),
    voiceNotes: text(data, "voiceNotes"),
  });
  if (!parsed.success) return { error: "Add at least one keyword and check the seed accounts." };
  try {
    await services.repositories.niche.save(parsed.data, true);
    revalidatePath("/niche");
    return { notice: "Niche approved. Collection starts with the next scheduled run." };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function collectNowAction(data: FormData): Promise<void> {
  const { services } = await requireSession();
  const platform = PlatformSchema.parse(text(data, "platform"));
  await services.collectPosts.execute(platform);
  revalidatePath("/health");
}

export async function updatePlaybookAction(): Promise<void> {
  const { services } = await requireSession();
  await services.updatePlaybook.execute();
  revalidatePath("/playbook");
}

export async function activatePlaybookAction(data: FormData): Promise<void> {
  const { services } = await requireSession();
  await services.repositories.playbooks.activate(text(data, "id"));
  revalidatePath("/playbook");
}

export async function setUserStatusAction(data: FormData): Promise<void> {
  await requireAdmin();
  const target = text(data, "id");
  const status = UserStatusSchema.parse(text(data, "status"));
  const users = getServices().users;
  const user = await users.findById(target);
  if (!user || user.role === "admin") return;
  await users.update(target, { status });
  revalidatePath("/admin");
}

export interface TokenState extends ActionState {
  /** The new token, shown once. It cannot be read back later. */
  readonly token?: string;
}

export async function createTokenAction(_prev: TokenState, data: FormData): Promise<TokenState> {
  const { user } = await requireSession();
  try {
    const { token } = await getServices().apiTokens.issue(user.id, text(data, "name"));
    return { token };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function revokeTokenAction(data: FormData): Promise<void> {
  const { user } = await requireSession();
  await getServices().apiTokens.revoke(user.id, text(data, "id"));
}
