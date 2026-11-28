import { asc, count, eq } from "drizzle-orm";
import { type User, USER_ROLES, USER_STATUSES } from "@planner/domain";
import type { NewUser, UserPatch, UserRepository } from "@planner/application";
import type { Database } from "../client";
import { users } from "../schema";

type UserRow = typeof users.$inferSelect;

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: USER_ROLES.find((r) => r === row.role) ?? "user",
  status: USER_STATUSES.find((s) => s === row.status) ?? "suspended",
  timezone: row.timezone,
  authentikId: row.authentikId,
  createdAt: row.createdAt,
  lastSeenAt: row.lastSeenAt,
});

/** Accounts are not scoped to anyone, so this is the one repository that is not built per user. */
export class DrizzleUserRepository implements UserRepository {
  constructor(
    private readonly db: Database,
    /** The timezone a new account starts with, until it can be changed. */
    private readonly defaultTimezone: string,
  ) {}

  async findById(id: string): Promise<User | null> {
    return this.one(await this.db.select().from(users).where(eq(users.id, id)).limit(1));
  }

  async findByAuthentikId(sub: string): Promise<User | null> {
    return this.one(await this.db.select().from(users).where(eq(users.authentikId, sub)).limit(1));
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.one(await this.db.select().from(users).where(eq(users.email, email)).limit(1));
  }

  async create(user: NewUser): Promise<User> {
    const [row] = await this.db.insert(users).values({ ...user, timezone: this.defaultTimezone }).returning();
    if (!row) throw new Error("Insert returned no user");
    return toUser(row);
  }

  async update(id: string, patch: UserPatch): Promise<User> {
    const [row] = await this.db.update(users).set(patch).where(eq(users.id, id)).returning();
    if (!row) throw new Error(`No user ${id}`);
    return toUser(row);
  }

  async countActive(): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(users).where(eq(users.status, "active"));
    return row?.n ?? 0;
  }

  async list(): Promise<User[]> {
    return (await this.db.select().from(users).orderBy(asc(users.createdAt))).map(toUser);
  }

  private one(rows: UserRow[]): User | null {
    const [row] = rows;
    return row ? toUser(row) : null;
  }
}
