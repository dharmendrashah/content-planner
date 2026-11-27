import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { connect, type DbHandle } from "./client";
import { runMigrations } from "./migrate";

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
