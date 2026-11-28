import { createServices, parseEnv } from "@planner/infrastructure";
import { createLog } from "./handlers";
import { DEFAULT_TICK, createTick } from "./tick";

const log = createLog();

const main = (): void => {
  const env = parseEnv(process.env);
  const services = createServices(env);
  const tick = createTick(services, env.DATABASE_URL, DEFAULT_TICK, log);

  // The same pass the cloud scheduler runs, every few minutes. A pass missed while the laptop sleeps is made up on the next.
  const runTick = async (): Promise<void> => {
    try {
      const result = await tick();
      if (result.tracking.completed + result.tracking.failed > 0 || result.users.some((u) => u.daily.ran || u.playbook)) {
        log("tick finished", result);
      }
    } catch (error) {
      console.error("tick failed", error);
    }
  };
  const timer = setInterval(() => void runTick(), 5 * 60_000);
  void runTick();
  log("worker started");

  const shutdown = async (): Promise<void> => {
    clearInterval(timer);
    log("worker stopping");
    await services.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
};

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
