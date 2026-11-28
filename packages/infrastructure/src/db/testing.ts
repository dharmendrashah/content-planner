import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { connect, type Database, type DbHandle } from "./client";
import { runMigrations } from "./migrate";
import { users } from "./schema";

export interface TestDatabase extends DbHandle {
  readonly container: StartedPostgreSqlContainer;
  stop(): Promise<void>;
}

export const startTestDatabase = async (): Promise<TestDatabase> => {
  const container = await new PostgreSqlContainer("pgvector/pgvector:pg17").start();
  const handle = connect(container.getConnectionUri());
  await runMigrations(handle.db);
  return {
    ...handle,
    container,
    stop: async () => {
      await handle.close();
      await container.stop();
    },
  };
};

/** Adds a user to a test database and returns their id. */
export const createTestUser = async (db: Database, email = "me@example.com"): Promise<string> => {
  const [row] = await db.insert(users).values({ email }).returning({ id: users.id });
  if (!row) throw new Error("Could not create a test user");
  return row.id;
};
