import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Database } from "./client";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("./migrations", import.meta.url));

export const runMigrations = async (db: Database): Promise<void> => {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
};

export const LEGACY_OWNER_EMAIL = "owner@daybook.invalid";

/**
 * The migration that added accounts gave everything from before to a placeholder owner. This points that account at a real
 * email so the person can claim it by signing in. Does nothing if it was already done.
 */
export const assignLegacyOwner = async (db: Database, email: string, timezone: string): Promise<boolean> => {
  const result = await db.execute(
    sql`UPDATE users SET email = ${email.trim().toLowerCase()}, timezone = ${timezone} WHERE email = ${LEGACY_OWNER_EMAIL} AND authentik_id IS NULL`,
  );
  return (result.rowCount ?? 0) > 0;
};
