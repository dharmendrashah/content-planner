"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  InvalidPostUrlError,
  InvalidTaskStateError,
  NoApprovedNicheError,
  NoHealthyPlatformError,
  TaskNotFoundError,
  BriefTooCloseError,
} from "@planner/application";
import { NicheProfileSchema, PLATFORMS, PlatformSchema, type Platform } from "@planner/domain";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, createSessionToken, passwordMatches } from "@/lib/auth";
import { getWebEnv } from "@/lib/env";
import { toDraft, toList, type NicheDraft } from "@/lib/niche-draft";
import { getServices } from "@/lib/services";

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

export async function loginAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const env = getWebEnv();
  const ok = await passwordMatches(text(data, "password"), env.ADMIN_PASSWORD, env.SESSION_SECRET);
  if (!ok) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { error: "That password is wrong." };
  }
  const store = await cookies();
  store.set(SESSION_COOKIE, await createSessionToken(env.SESSION_SECRET, Date.now()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env["NODE_ENV"] === "production" && process.env["COOKIE_SECURE"] !== "false",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

export async function buildTaskAction(): Promise<ActionState> {
  try {
    const result = await getServices().buildDailyTask.execute();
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
  try {
    const result = await getServices().generateSamples.execute({ taskId: text(data, "taskId") });
    revalidatePath("/");
    if (result.samples.length === 0) return { error: "No draft passed the checks this time. Try again." };
    return { notice: result.passed ? `${result.samples.length} posts ready.` : `${result.samples.length} posts ready. The reviewer still had notes on this set, so read them before posting.` };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function recordLinkAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  try {
    await getServices().recordPostedLink.execute({ taskId: text(data, "taskId"), url: text(data, "url") });
    revalidatePath("/");
    return { notice: "Tracking started. Results appear after 1 hour, 1 day, 3 days and 7 days." };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function skipTaskAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  try {
    await getServices().skipTask.execute({ taskId: text(data, "taskId"), reason: text(data, "reason") });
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
    const profile = await getServices().expandNiche.execute({
      description,
      seedAccounts: seeds.filter((s): s is { platform: Platform; handle: string } => s !== null),
    });
    return { draft: toDraft(profile) };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function approveNicheAction(_prev: ActionState, data: FormData): Promise<ActionState> {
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
    await getServices().repositories.niche.save(parsed.data, true);
    revalidatePath("/niche");
    return { notice: "Niche approved. Collection starts with the next scheduled run." };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

export async function collectNowAction(data: FormData): Promise<void> {
  const platform = PlatformSchema.parse(text(data, "platform"));
  await getServices().collectPosts.execute(platform);
  revalidatePath("/health");
}

export async function updatePlaybookAction(): Promise<void> {
  await getServices().updatePlaybook.execute();
  revalidatePath("/playbook");
}

export async function activatePlaybookAction(data: FormData): Promise<void> {
  await getServices().repositories.playbooks.activate(text(data, "id"));
  revalidatePath("/playbook");
}
