import { CatchUpDaily, NoApprovedNicheError } from "@planner/application";
import {
  createServices,
  parseEnv,
  registerJobs,
  startBoss,
  DEFAULT_SCHEDULE,
  type JobHandlers,
} from "@planner/infrastructure";

const log = (message: string, extra?: unknown): void => {
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      message,
      ...(extra === undefined ? {} : { extra }),
    }),
  );
};

const main = async (): Promise<void> => {
  const env = parseEnv(process.env);
  const services = createServices(env);
  const boss = await startBoss(env.DATABASE_URL);

  const handlers: JobHandlers = {
    collect: async (platform) => {
      try {
        const runs = await services.collectPosts.execute(platform);
        log(
          "collect finished",
          runs.map((r) => ({
            platform: r.platform,
            status: r.status,
            items: r.itemCount,
          })),
        );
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
      log(
        playbook
          ? "playbook updated"
          : "playbook unchanged: not enough evidence yet",
      );
    },
  };

  await registerJobs(boss, handlers, {
    ...DEFAULT_SCHEDULE,
    timezone: env.SCHEDULE_TZ,
  });

  // Cron ticks that fire while the laptop is asleep are lost, so check again every few minutes.
  const catchUp = new CatchUpDaily({
    tasks: services.repositories.tasks,
    runs: services.repositories.runs,
    clock: services.clock,
    timezone: env.SCHEDULE_TZ,
    collect: (platform) => handlers.collect(platform),
    build: () => handlers.buildDailyTask(),
  });
  const runCatchUp = async (): Promise<void> => {
    try {
      const result = await catchUp.execute();
      if (result.ran)
        log("caught up after a missed schedule", {
          collected: result.collected,
          failed: result.failed,
        });
    } catch (error) {
      console.error("catch-up failed", error);
    }
  };
  const timer = setInterval(() => void runCatchUp(), 5 * 60_000);
  void runCatchUp();
  log("worker started", { timezone: env.SCHEDULE_TZ });

  const shutdown = async (): Promise<void> => {
    clearInterval(timer);
    log("worker stopping");
    await boss.stop();
    await services.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
};

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
