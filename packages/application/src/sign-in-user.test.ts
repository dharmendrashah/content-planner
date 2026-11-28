import { describe, expect, it } from "vitest";
import { InMemoryUsers } from "./testing/fakes";
import { AccountSuspendedError, EmailInUseError, SignInUser } from "./sign-in-user";

const NOW = new Date("2026-11-29T10:00:00Z");
const make = (users = new InMemoryUsers(), config: Partial<ConstructorParameters<typeof SignInUser>[0]> = {}) => ({
  users,
  signIn: new SignInUser({ users, ownerEmail: "owner@elitale.com", adminGroup: "daybook-admins", maxUsers: 3, clock: { now: () => NOW }, ...config }),
});
const identity = (over: Partial<Parameters<SignInUser["execute"]>[0]> = {}) => ({ sub: "sub-1", email: "a@example.com", name: "Alice", groups: [] as string[], ...over });

describe("SignInUser", () => {
  it("creates an active user on first sign-in, as a normal user", async () => {
    const { signIn, users } = make();
    const { user, created } = await signIn.execute(identity());
    expect(created).toBe(true);
    expect(user).toMatchObject({ email: "a@example.com", name: "Alice", role: "user", status: "active", authentikId: "sub-1" });
    expect(users.all()).toHaveLength(1);
  });

  it("finds the same user by their Authentik id the next time, and records the visit", async () => {
    const { signIn } = make();
    const first = await signIn.execute(identity());
    const again = await signIn.execute(identity({ name: "Alice B" }));
    expect(again.created).toBe(false);
    expect(again.user.id).toBe(first.user.id);
    expect(again.user.lastSeenAt).toEqual(NOW);
  });

  it("makes someone in the admin group an admin", async () => {
    const { signIn } = make();
    expect((await signIn.execute(identity({ groups: ["daybook-admins"] }))).user.role).toBe("admin");
  });

  it("keeps an admin's role in step with the group on later sign-ins", async () => {
    const { signIn } = make();
    await signIn.execute(identity({ groups: ["daybook-admins"] }));
    expect((await signIn.execute(identity({ groups: [] }))).user.role).toBe("user");
  });

  it("claims the owner's existing account when the owner signs in, and only then", async () => {
    const users = new InMemoryUsers([{ id: "owner-id", email: "owner@elitale.com", name: "Owner", role: "admin", status: "active", authentikId: null }]);
    const { signIn } = make(users);
    const { user, created } = await signIn.execute(identity({ sub: "owner-sub", email: "Owner@Elitale.com", groups: ["daybook-admins"] }));
    expect(created).toBe(false);
    expect(user).toMatchObject({ id: "owner-id", authentikId: "owner-sub", role: "admin" });
    expect(users.all()).toHaveLength(1);
  });

  it("does not hand the owner's data to someone who only has the owner's email", async () => {
    const users = new InMemoryUsers([{ id: "owner-id", email: "owner@elitale.com", name: "Owner", role: "admin", status: "active", authentikId: null }]);
    const { signIn } = make(users);
    await expect(signIn.execute(identity({ sub: "impostor", email: "owner@elitale.com", groups: [] }))).rejects.toBeInstanceOf(EmailInUseError);
    expect(users.all()[0]?.authentikId).toBeNull();
  });

  it("refuses an email that already belongs to another Authentik account", async () => {
    const { signIn } = make();
    await signIn.execute(identity());
    await expect(signIn.execute(identity({ sub: "someone-else" }))).rejects.toBeInstanceOf(EmailInUseError);
  });

  it("puts new users on the waiting list once the app is full, but never the owner or an admin", async () => {
    const { signIn } = make(new InMemoryUsers(), { maxUsers: 2 });
    await signIn.execute(identity({ sub: "1", email: "1@example.com" }));
    await signIn.execute(identity({ sub: "2", email: "2@example.com" }));
    expect((await signIn.execute(identity({ sub: "3", email: "3@example.com" }))).user.status).toBe("waiting");
    expect((await signIn.execute(identity({ sub: "4", email: "4@example.com", groups: ["daybook-admins"] }))).user.status).toBe("active");
  });

  it("blocks a suspended user", async () => {
    const { signIn, users } = make();
    const { user } = await signIn.execute(identity());
    users.setStatus(user.id, "suspended");
    await expect(signIn.execute(identity())).rejects.toBeInstanceOf(AccountSuspendedError);
  });

  it("requires an email, because every account is keyed by one", async () => {
    const { signIn } = make();
    await expect(signIn.execute(identity({ email: "" }))).rejects.toThrow(/email/i);
  });
});
