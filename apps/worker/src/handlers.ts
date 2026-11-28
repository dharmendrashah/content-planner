import { NoApprovedNicheError } from "@planner/application";
import type { JobHandlers, Services } from "@planner/infrastructure";

export type Log = (message: string, extra?: unknown) => void;

export const createLog =
  (): Log =>
  (message, extra) => {
    console.log(JSON.stringify({ time: new Date().toISOString(), message, ...(extra === undefined ? {} : { extra }) }));
  };

/** What each scheduled job does. Shared by the long-running worker and the serverless tick. */
export const createHandlers = (services: Services, log: Log): JobHandlers => ({
  collect: async (platform) => {
    try {
      const runs = await services.collectPosts.execute(platform);
      log("collect finished", runs.map((r) => ({ platform: r.platform, status: r.status, items: r.itemCount })));
    } catch (error) {
      if (!(error instanceof NoApprovedNicheError)) throw error;
      log("collect skipped: no approved niche");
    }
  },
  buildDailyTask: async () => {
    try {
      const result = await services.buildDailyTask.execute();
      log("daily tasks ready", {
        built: result.tasks.map((t) => `${t.platform}:${t.format}`),
        skipped: result.skipped.map((s) => `${s.platform}: ${s.reason}`),
      });
    } catch (error) {
      if (!(error instanceof NoApprovedNicheError)) throw error;
      log("tasks skipped: no approved niche");
    }
  },
  trackMetrics: async (payload) => {
    const lift = await services.trackPostMetrics.execute(payload);
    log("metrics tracked", { ...payload, lift });
  },
  updatePlaybook: async () => {
    const playbook = await services.updatePlaybook.execute();
    log(playbook ? "playbook updated" : "playbook unchanged: not enough evidence yet");
  },
});
