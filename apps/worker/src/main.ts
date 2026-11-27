import { NoApprovedNicheError } from "@planner/application";
import {
  createServices,
  parseEnv,
  registerJobs,
  startBoss,
  DEFAULT_SCHEDULE,
} from "@planner/infrastructure";

const log = (message: string, extra?: unknown): void => {
  console.log(JSON.stringify({ time: new Date().toISOString(), message, ...(extra === undefined ? {} : { extra }) }));
};

const main = async (): Promise<void> => {
  const env = parseEnv(process.env);
  const services = createServices(env);
  const boss = await startBoss(env.DATABASE_URL);

  await registerJobs(
    boss,
    {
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
    },
    { ...DEFAULT_SCHEDULE, timezone: env.SCHEDULE_TZ },
  );
  log("worker started");

  const shutdown = async (): Promise<void> => {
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
