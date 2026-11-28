import { http } from "@google-cloud/functions-framework";
import { createServices, parseEnv } from "@planner/infrastructure";
import { createLog } from "./handlers";
import { DEFAULT_TICK, createTick } from "./tick";

const log = createLog();

let tick: ReturnType<typeof createTick> | null = null;
const getTick = (): ReturnType<typeof createTick> => {
  if (!tick) {
    const env = parseEnv(process.env);
    tick = createTick(createServices(env), env.DATABASE_URL, { timezone: env.SCHEDULE_TZ, ...DEFAULT_TICK }, log);
  }
  return tick;
};

/** Called by Cloud Scheduler every five minutes. The function is private, so only the scheduler's identity can reach it. */
http("tick", async (_req, res) => {
  try {
    const result = await getTick()();
    log("tick finished", result);
    res.status(200).json(result);
  } catch (error) {
    console.error("tick failed", error);
    res.status(500).json({ error: error instanceof Error ? error.message : "tick failed" });
  }
});
