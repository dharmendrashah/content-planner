import { NoApprovedNicheError } from "@planner/application";
import type { Platform } from "@planner/domain";
import type { TrackPayload, UserServices } from "@planner/infrastructure";

export type Log = (message: string, extra?: unknown) => void;

export const createLog =
  (): Log =>
  (message, extra) => {
    console.log(JSON.stringify({ time: new Date().toISOString(), message, ...(extra === undefined ? {} : { extra }) }));
  };

export interface Handlers {
  collect(platform: Platform): Promise<void>;
  buildDailyTask(): Promise<void>;
  trackMetrics(payload: TrackPayload): Promise<void>;
}

/** What each piece of one person's scheduled work does. */
export const createHandlers = (services: UserServices, log: Log): Handlers => ({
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
    const lift = await services.trackPostMetrics.execute({ taskId: payload.taskId, postId: payload.postId, horizon: payload.horizon });
    log("metrics tracked", { ...payload, lift });
  },
});
