import type { User } from "@planner/domain";
import { AccountSuspendedError, EmailInUseError } from "./errors";

export { AccountSuspendedError, EmailInUseError };
import type { Clock, UserRepository } from "./ports";

export interface Identity {
  /** The `sub` claim: Authentik's stable id for the account. */
  readonly sub: string;
  readonly email: string;
  readonly name: string | null;
  readonly groups: readonly string[];
}

export interface SignInConfig {
  readonly users: UserRepository;
  /** The account that was created ahead of time to own the data from before Daybook had users. */
  readonly ownerEmail: string;
  readonly adminGroup: string;
  readonly maxUsers: number;
  readonly clock: Clock;
}

export interface SignInResult {
  readonly user: User;
  readonly created: boolean;
}

/**
 * Turns a verified Authentik identity into a Daybook user. Accounts are matched on the Authentik id, never on the
 * email alone, because the email is not verified: the one exception is the owner's pre-made account, which is claimed
 * only by someone in the admin group.
 */
export class SignInUser {
  constructor(private readonly config: SignInConfig) {}

  async execute(identity: Identity): Promise<SignInResult> {
    const email = identity.email.trim().toLowerCase();
    if (email === "") throw new Error("Your Authentik account has no email address. Add one and sign in again.");
    const isAdmin = identity.groups.includes(this.config.adminGroup);
    const { users, clock } = this.config;

    const known = await users.findByAuthentikId(identity.sub);
    if (known) return { user: await this.refresh(known, identity, isAdmin), created: false };

    const sameEmail = await users.findByEmail(email);
    if (sameEmail) {
      const isOwnerClaim = sameEmail.authentikId === null && email === this.config.ownerEmail.trim().toLowerCase() && isAdmin;
      if (!isOwnerClaim) throw new EmailInUseError();
      const claimed = await users.update(sameEmail.id, {
        authentikId: identity.sub,
        name: identity.name ?? sameEmail.name,
        role: "admin",
        lastSeenAt: clock.now(),
      });
      return { user: claimed, created: false };
    }

    const full = (await users.countActive()) >= this.config.maxUsers;
    const created = await users.create({
      email,
      name: identity.name,
      role: isAdmin ? "admin" : "user",
      status: full && !isAdmin ? "waiting" : "active",
      authentikId: identity.sub,
    });
    return { user: await users.update(created.id, { lastSeenAt: clock.now() }), created: true };
  }

  private async refresh(user: User, identity: Identity, isAdmin: boolean): Promise<User> {
    if (user.status === "suspended") throw new AccountSuspendedError();
    const room = user.status === "waiting" && (await this.config.users.countActive()) < this.config.maxUsers;
    return this.config.users.update(user.id, {
      name: identity.name ?? user.name,
      role: isAdmin ? "admin" : "user",
      ...(room ? { status: "active" as const } : {}),
      lastSeenAt: this.config.clock.now(),
    });
  }
}
