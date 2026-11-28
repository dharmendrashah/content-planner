"use server";

import { buildRecreationPrompt } from "@planner/application";
import { PLATFORMS, PlatformSchema } from "@planner/domain";
import type { SelectedTask, TodayData } from "@/lib/data-types";
import { todayIn } from "@/lib/today";
import { findSession, requireSession } from "@/lib/current-user";
import { TOOLS } from "@/lib/mcp/tools";
import { getServices } from "@/lib/services";

/** Everything the Today page needs for one day, and for the platform picked within it. */
export async function loadToday(params: { date?: string; platform?: string }): Promise<TodayData> {
  const { user, services } = await requireSession();
  const { repositories } = services;
  const today = todayIn(user.timezone);
  const viewDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
  const [dayTasks, history, runs] = await Promise.all([repositories.tasks.listByDate(viewDate), repositories.tasks.listRecent(200), repositories.runs.latest()]);
  const tasks = [...dayTasks].sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));

  const newestRun = runs.reduce<Date | null>((latest, r) => (latest && latest > r.finishedAt ? latest : r.finishedAt), null);
  const collected = runs.reduce((sum, r) => sum + r.itemCount, 0);

  const wanted = PlatformSchema.safeParse(params.platform);
  const task = (wanted.success ? tasks.find((t) => t.platform === wanted.data) : undefined) ?? tasks.find((t) => t.status === "pending") ?? tasks[0];

  let selected: SelectedTask | null = null;
  if (task) {
    const [source, analysis, outcomes, niche] = await Promise.all([
      repositories.posts.findById(task.sourcePostId),
      repositories.analyses.find(task.sourcePostId),
      repositories.learning.recentOutcomes(60),
      repositories.niche.getApproved(),
    ]);
    selected = {
      task,
      source: source
        ? {
            url: source.url,
            platform: source.platform,
            authorHandle: source.authorHandle,
            text: source.text,
            metrics: {
              ...(source.metrics.views === undefined ? {} : { views: source.metrics.views }),
              ...(source.metrics.likes === undefined ? {} : { likes: source.metrics.likes }),
              ...(source.metrics.comments === undefined ? {} : { comments: source.metrics.comments }),
            },
          }
        : null,
      analysis: analysis ? { hookType: analysis.hookType, topic: analysis.topic } : null,
      results: outcomes.filter((o) => o.taskId === task.id).map((o) => ({ horizon: o.horizon, lift: o.lift })),
      recreationPrompt:
        source && niche ? buildRecreationPrompt({ niche, source, analysis, brief: task.brief, platform: task.platform, format: task.format, now: new Date() }) : null,
    };
  }

  return { today, viewDate, tasks, history, newestRun, collected, selected };
}

export async function loadNiche() {
  return await (await requireSession()).services.repositories.niche.getApproved();
}

/** Who is signed in, for the sidebar. */
export async function loadMe() {
  const session = await findSession();
  if (!session) return null;
  const { user } = session;
  return { name: user.name ?? user.email, email: user.email, role: user.role };
}

export async function loadPerformance() {
  const { repositories } = (await requireSession()).services;
  const [outcomes, arms] = await Promise.all([repositories.learning.recentOutcomes(60), repositories.tasks.armStats()]);
  return { outcomes, arms };
}

export async function loadPlaybook() {
  return await (await requireSession()).services.repositories.playbooks.listVersions(12);
}

export async function loadHealth() {
  const { runs } = (await requireSession()).services.repositories;
  const [latest, spent] = await Promise.all([runs.latest(), runs.spentSince(new Date(Date.now() - 86_400_000))]);
  return { runs: latest, spentInr: spent, budgetInr: Number(process.env["MINDCASE_DAILY_BUDGET_INR"] ?? 10) };
}

/** Every account with what it spent in the last 24 hours, for the admin page. */
export async function loadAdmin() {
  const session = await findSession();
  if (session?.user.role !== "admin") return null;
  const { services } = session;
  const since = new Date(Date.now() - 86_400_000);
  const root = getServices();
  const all = await root.users.list();
  const rows = await Promise.all(
    all.map(async (u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      status: u.status,
      lastSeenAt: u.lastSeenAt,
      spentInr: await root.forUser(u).repositories.runs.spentSince(since),
    })),
  );
  return {
    users: rows,
    totalSpentInr: await services.repositories.runs.spentSinceAllUsers(since),
    globalBudgetInr: Number(process.env["GLOBAL_DAILY_BUDGET_INR"] ?? 150),
    maxUsers: Number(process.env["MAX_USERS"] ?? 10),
  };
}

/** The MCP page: the address to connect to, the person's live tokens, and what each tool does. */
export async function loadMcp() {
  const { user } = await requireSession();
  const root = getServices();
  return {
    endpoint: new URL("/api/mcp", process.env["PUBLIC_URL"] ?? "http://localhost:3000").toString(),
    tokens: await root.apiTokens.list(user.id),
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description, readOnly: t.readOnly })),
  };
}
