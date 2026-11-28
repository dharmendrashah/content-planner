import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

export interface DbHandle {
  readonly db: Database;
  readonly pool: pg.Pool;
  close(): Promise<void>;
}

export const connect = (connectionString: string, max = 10): DbHandle => {
  const pool = new pg.Pool({ connectionString, max });
  return { db: drizzle(pool, { schema }), pool, close: () => pool.end() };
};
