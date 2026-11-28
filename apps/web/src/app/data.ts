"use server";

import { buildRecreationPrompt } from "@planner/application";
import { PLATFORMS, PlatformSchema } from "@planner/domain";
import type { SelectedTask, TodayData } from "@/lib/data-types";
import { getServices } from "@/lib/services";

const todayLocal = (): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: process.env["SCHEDULE_TZ"] ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Everything the Today page needs for one day, and for the platform picked within it. */
export async function loadToday(params: { date?: string; platform?: string }): Promise<TodayData> {
  const { repositories } = getServices();
  const today = todayLocal();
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
  return await getServices().repositories.niche.getApproved();
}

export async function loadPerformance() {
  const { repositories } = getServices();
  const [outcomes, arms] = await Promise.all([repositories.learning.recentOutcomes(60), repositories.tasks.armStats()]);
  return { outcomes, arms };
}

export async function loadPlaybook() {
  return await getServices().repositories.playbooks.listVersions(12);
}

export async function loadHealth() {
  const { runs } = getServices().repositories;
  const [latest, spent] = await Promise.all([runs.latest(), runs.spentSince(new Date(Date.now() - 86_400_000))]);
  return { runs: latest, spentInr: spent, budgetInr: Number(process.env["MINDCASE_DAILY_BUDGET_INR"] ?? 10) };
}
