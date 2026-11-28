import { PgBoss } from "pg-boss";
import { TRACK_JOB } from "./tracking";

export const startBoss = async (connectionString: string): Promise<PgBoss> => {
  const boss = new PgBoss(connectionString);
  boss.on("error", (error) => {
    console.error("pg-boss error", error);
  });
  await boss.start();
  return boss;
};

export const startBossClient = async (connectionString: string): Promise<PgBoss> => {
  const boss = new PgBoss({ connectionString, supervise: false, schedule: false });
  boss.on("error", (error) => {
    console.error("pg-boss error", error);
  });
  await boss.start();
  // A client that only sends or fetches tracking jobs may not have created it, so make sure the queue exists. Safe to repeat.
  await boss.createQueue(TRACK_JOB);
  return boss;
};
