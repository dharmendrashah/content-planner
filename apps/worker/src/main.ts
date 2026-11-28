import { CatchUpDaily } from "@planner/application";
import { createServices, DEFAULT_SCHEDULE, parseEnv, registerJobs, startBoss } from "@planner/infrastructure";
import { createHandlers, createLog } from "./handlers";

const log = createLog();

const main = async (): Promise<void> => {
  const env = parseEnv(process.env);
  const services = createServices(env);
  const boss = await startBoss(env.DATABASE_URL);
  const handlers = createHandlers(services, log);

  await registerJobs(boss, handlers, { ...DEFAULT_SCHEDULE, timezone: env.SCHEDULE_TZ });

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
      if (result.ran) log("caught up after a missed schedule", { collected: result.collected, failed: result.failed });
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
