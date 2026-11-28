import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { startTestDatabase, type TestDatabase } from "./testing";
import { LEGACY_OWNER_EMAIL, assignLegacyOwner } from "./migrate";
import { users } from "./schema";

let database: TestDatabase;
beforeAll(async () => {
  database = await startTestDatabase();
});
afterAll(async () => {
  await database.stop();
});

describe("assignLegacyOwner", () => {
  it("points the placeholder owner at a real email, once", async () => {
    await database.db.insert(users).values({ email: LEGACY_OWNER_EMAIL, role: "admin" });
    expect(await assignLegacyOwner(database.db, " Me@Example.com ", "Asia/Kolkata")).toBe(true);
    const [row] = await database.db.select().from(users).where(eq(users.email, "me@example.com"));
    expect(row).toMatchObject({ role: "admin", timezone: "Asia/Kolkata", authentikId: null });
    expect(await assignLegacyOwner(database.db, "other@example.com", "UTC")).toBe(false);
  });

  it("does nothing on a fresh database that never had one", async () => {
    await database.db.delete(users);
    expect(await assignLegacyOwner(database.db, "me@example.com", "UTC")).toBe(false);
  });
});
