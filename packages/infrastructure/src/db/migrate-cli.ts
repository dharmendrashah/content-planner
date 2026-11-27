import { connect } from "./client";
import { runMigrations } from "./migrate";

const url = process.env["DATABASE_URL"];
if (!url) {
  console.error("DATABASE_URL is required to run migrations.");
  process.exit(1);
}

const handle = connect(url);
runMigrations(handle.db)
  .then(() => {
    console.log("Migrations applied.");
    return handle.close();
  })
  .catch((error: unknown) => {
    console.error("Migration failed:", error);
    process.exit(1);
  });
