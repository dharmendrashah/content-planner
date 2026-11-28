export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * active: can use the app. suspended: blocked by an admin. waiting: signed up while the app was at capacity,
 * and let in when there is room.
 */
export const USER_STATUSES = ["active", "suspended", "waiting"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface User {
  readonly id: string;
  readonly email: string;
  readonly name: string | null;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly timezone: string;
  /** The `sub` of the Authentik account. Null for an account that has been created ahead of its first sign-in. */
  readonly authentikId: string | null;
  readonly createdAt: Date;
  readonly lastSeenAt: Date | null;
}
