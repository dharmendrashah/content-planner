import { connect } from "./client";
import { assignLegacyOwner, runMigrations } from "./migrate";

const url = process.env["DATABASE_URL"];
if (!url) {
  console.error("DATABASE_URL is required to run migrations.");
  process.exit(1);
}

const handle = connect(url);
const ownerEmail = process.env["OWNER_EMAIL"];
runMigrations(handle.db)
  .then(async () => {
    if (ownerEmail && (await assignLegacyOwner(handle.db, ownerEmail, process.env["SCHEDULE_TZ"] ?? "UTC"))) {
      console.log("Data from before accounts now belongs to the owner email.");
    }
    console.log("Migrations applied.");
    return handle.close();
  })
  .catch((error: unknown) => {
    console.error("Migration failed:", error);
    process.exit(1);
  });
