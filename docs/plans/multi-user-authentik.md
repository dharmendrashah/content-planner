# Multi-user Daybook with Authentik login

- Status: phases 0 to 4 shipped on 2026-11-29. Phase 5 (hardening) is not done, see the end of this file.
- Created: 2026-11-29

## Goal

Several people can sign in to Daybook with their `auth.staging.elitale.com` account. Each person has their own niche,
daily tasks, playbook, results and spend. Nobody can see anyone else's data. Today's data stays with you.

## Decisions (answered by you)

- **Sign-up:** open. Anyone with an account on that Authentik can sign in. Because every user costs money every day,
  this plan adds a global spending cap and a user cap so open sign-up cannot run up the bill.
- **Budget:** each user gets their own ₹10/day Mindcase budget and record limits. A global daily ceiling sits on top.
- **Existing data:** belongs to you. It is backfilled to your user and claimed when you first sign in.
- **Provider 3:** unknown. Authentik allows one application per provider, so this plan creates a new provider for Daybook
  (a copy of provider 3's settings if it is free, which can then be attached to the Daybook application).

## How `automatedLinkedIn` does it (what we reuse, and where we differ)

| | automatedLinkedIn | Daybook (this plan) |
| --- | --- | --- |
| Login | Browser SPA, public OIDC client with PKCE, bearer token to the API | **Server-side** code flow with PKCE and a client secret. The browser never holds a token |
| API auth | `jose` verifies the JWT against Authentik's JWKS on every call | Same library verifies the ID token once at login. After that a signed session cookie carries the user id |
| User row | `User.authentikId` = token `sub`, created just in time | Same: `users.authentik_id`, created on first login |
| Data separation | `userId` column on every owned table | Same, plus scoped repositories and isolation tests |
| Provisioning | Authentik blueprint in the repo | Same: `infra/authentik/daybook.yaml` |

We differ on the login flow on purpose. Daybook's pages call server functions and API routes on the same origin, so a
cookie session is simpler and safer than shipping tokens to the browser.

## Authentik side

Create (by blueprint, or by hand in the admin UI):

- **Provider** (OAuth2/OpenID): name `Daybook`, client type **confidential**, client ID `daybook`, authorization flow
  `default-provider-authorization-implicit-consent`, invalidation flow `default-provider-invalidation-flow`, signing key
  `authentik Self-signed Certificate`, subject mode `hashed_user_id`, scopes `openid email profile`.
- **Redirect URIs** (strict): `https://daybook.elitale.com/auth/callback`,
  `https://daybook-web-37sgghbe4a-el.a.run.app/auth/callback`, `http://localhost:3000/auth/callback`.
  **Post-logout** URIs: the same hosts with `/login`.
- **Application:** name `Daybook`, slug `daybook`, launch URL `https://daybook.elitale.com/`.
- **Groups:** `daybook-admins` (can open the admin page and claim the owner account).
- Issuer to configure in Daybook: `https://auth.staging.elitale.com/application/o/daybook/`.

## Architecture

1. `GET /auth/login`: create `state`, `nonce` and a PKCE verifier, keep them in a short-lived signed cookie, redirect to
   Authentik.
2. `GET /auth/callback`: check `state`, exchange the code (client secret + verifier), verify the ID token with `jose`
   against the JWKS (`iss`, `aud`, `exp`, `nonce`), find or create the user by `sub`, set the session cookie.
3. **Session:** the existing signed cookie, now carrying `{ userId, exp }`. `proxy.ts` still gates every route and sends
   signed-out visitors to `/auth/login`.
4. Server functions and API routes call `requireUser()` and pass the user id down. Nothing reads "the" niche or "the"
   task list any more.
5. `GET /auth/logout`: clear the cookie and end the Authentik session (`end_session_endpoint`).
6. The Cloudflare Worker already forwards the public host, so the callback URL is the public one.

New settings: `AUTHENTIK_ISSUER`, `AUTHENTIK_CLIENT_ID`, `AUTHENTIK_CLIENT_SECRET` (Secret Manager), `PUBLIC_URL`,
`OWNER_EMAIL`, `MAX_USERS`, `GLOBAL_DAILY_BUDGET_INR`. Libraries: `oauth4webapi` and `jose`.
The `ADMIN_PASSWORD` login is removed after cutover (a flag keeps it for emergency owner access, off by default).

## Data model

New table `users`: `id`, `authentik_id` (unique, nullable until first login), `email` (unique), `name`,
`role` (`user` | `admin`), `status` (`active` | `suspended` | `waiting`), `created_at`, `last_seen_at`.

| Table | Change |
| --- | --- |
| `niche_profiles`, `playbooks`, `tasks`, `outcomes`, `accounts` | add `user_id` (FK, not null after backfill). `tasks` unique becomes `(user_id, date, platform)` |
| `collector_runs` | add `user_id`. The spend ledger becomes per user, and a global sum feeds the ceiling |
| `posts` | stays one shared corpus (unique `(platform, external_id)`, shared embeddings). Own posts get `owner_user_id` |
| new `user_posts` | `(user_id, post_id, collected_at)`: which posts are in a user's pool, so one user's niche is never visible to another |
| `post_analyses` | primary key becomes `(user_id, post_id)`, because relevance grades depend on the user's niche |
| pg-boss tracking jobs | payload gains `userId` |

Backfill: one migration creates your user from `OWNER_EMAIL`, sets `user_id` on every existing row, and then makes the
column not null. A full `pg_dump` is taken first. On your first login the row is claimed if the email matches **and** you
are in `daybook-admins`. Authentik sign-up does not verify email, so email alone must not claim an account.

Data access: repositories take a user id (`repositories.forUser(id)`). Only system jobs get unscoped access. A shared
isolation test suite creates two users and asserts that no repository method returns the other's rows. Row-level
security in Postgres is a later, second line of defence.

## Cost control (the part open sign-up makes critical)

- **Mindcase:** per user ₹10/day hard cap (already built, now keyed by user) plus a global ceiling
  `GLOBAL_DAILY_BUDGET_INR`. Record limits are planned per user from their own budget.
- **Gemini is the bigger bill.** At the earlier estimate (about 10M input and 4M output tokens a month for one user),
  Gemini costs more per user than Mindcase. Add per-user LLM metering (tokens from each call's usage, stored per user)
  and a per-user daily token cap before opening sign-up widely.
- **User cap:** `MAX_USERS`. Past it, new users see "Daybook is at capacity" and sit in `waiting`.
- **Stagger:** each user's daily run starts at a spread-out time so Mindcase and Gemini are not hit by everyone at once.

## Pipeline at scale

The 5-minute tick today runs one user's day inside one request. With several users it only enqueues, and workers drain:

- Tick: for each active user with an approved niche whose day is not done, enqueue a `daily-user` job
  (`singletonKey = user:date`).
- Workers drain with a concurrency limit (start at 3). One user's day is about 10 to 15 minutes, so a 60-minute request
  handles a few users. If the user count grows, move to Cloud Tasks pushing one job per request to `max-instances` > 1.
- The catch-up logic (collect from 05:00, build from 06:00 in the user's timezone) stays, per user. Add `users.timezone`.

## UI

- Sidebar footer: name, email, sign out.
- First run for a new user: the existing "describe your niche" empty state.
- Admin page (role `admin`): users, status, last seen, 24-hour Mindcase and LLM spend, suspend or activate, capacity.
- Health page: the signed-in user's runs and spend, plus a global total for admins.
- Ask page tools (`findSimilarPosts`, `getTrending`, `getOutcomes`, `getPlaybook`) read only the user's own pool.

## Phases

Each phase ships on its own, with tests, and leaves production working.

0. **Authentik** (needs access, see below): provider, application, group, blueprint committed. Check the discovery URL
   `/application/o/daybook/.well-known/openid-configuration`.
1. **Scoping, no login change.** `users` + `user_id` + scoped repositories + isolation tests + backfill. The app still
   uses the password and acts as the owner. Deploy and verify nothing changed.
2. **Login.** `/auth/*` routes, session, `proxy.ts`, user menu. Password login stays as a fallback behind a flag for one
   release, then is removed.
3. **Per-user pipeline and budgets.** Fan-out jobs, per-user ledger and quotas, global ceiling, user cap, timezone.
4. **Admin and LLM metering.** Admin page, per-user token cap, capacity page.
5. **Hardening.** Row-level security, rate limits on sign-in and expensive actions, account deletion (cascades).

## Edge cases and risks

- **Tenant leaks are the main risk.** Every query that forgot a user id is a leak. Mitigation: scoped repositories only,
  the shared isolation suite, a lint rule against importing unscoped repositories in web code, RLS in phase 5.
- **Open sign-up and cost.** A bot can create accounts. The user cap, the global ceiling and the waiting state limit the
  damage. Consider requiring a group membership or an Authentik policy later without code changes.
- **Email claims.** Never link or claim by an unverified email (see Data model).
- **Three hosts** (custom domain, `run.app`, localhost) all need exact redirect URIs in Authentik.
- **Authentik down:** existing sessions keep working (the cookie is ours). Only new logins fail.
- **Session lifetime** versus Authentik's: use 7 days, and send users back through Authentik on expiry. Logout also ends
  the Authentik session.
- **Server action and API calls from an expired session** must return a sign-in redirect, not an error page.
- **Shared Mindcase key:** per-user attribution exists only in our ledger. The Mindcase dashboard shows one total, and it
  is also shared with `automatedLinkedIn`. A separate key for Daybook is strongly advised.
- **Backfill is one-way.** Take a database backup first. Rollback is restoring it.
- **Per-user timezone:** daily "today" and the 06:00 build depend on it, and the history and date views must use the
  viewing user's timezone.
- **`sub` is hashed** (`hashed_user_id`): store it as an opaque string.
- **Cookie and Worker:** the cookie is host-only and `Secure`, which works behind the Cloudflare Worker.

## Verification

- Unit and integration tests for the OIDC code flow (valid, wrong `state`, wrong `nonce`, expired token, wrong issuer or
  audience), session, and `requireUser`.
- The isolation suite: two users, every repository method and every server function.
- Migration test on a copy of production: counts before and after, all rows owned, nothing orphaned.
- Browser test with two real Authentik accounts: each sees only their own niche and tasks, and the admin sees both.
- Budget tests: one user hitting the cap does not affect another, and the global ceiling stops everyone.
- `pnpm typecheck && pnpm lint && pnpm test`, then CI and deploy, then a manual check on `daybook.elitale.com`.

## Needed from you

1. **Authentik access for phase 0.** Either (a) you create the provider and application from the values above in the
   admin UI and tell me, or (b) you give me an Authentik API token limited to creating the provider, application and
   group, and I apply the blueprint. Which is provider 3 would also settle whether it can be reused.
2. **Your Authentik sign-in email** (`OWNER_EMAIL`), and confirmation that your user will be in `daybook-admins`.
3. **Numbers:** `MAX_USERS` and `GLOBAL_DAILY_BUDGET_INR`. A suggested start is 10 users and ₹150 a day.
4. A **separate Mindcase key** for Daybook, so the cap and the dashboard mean the same thing.

## What shipped, and what did not

Shipped: the Authentik provider, application and `daybook-admins` group (`infra/authentik/daybook.yaml`), the `users` table and
per-user scoping of every repository with an isolation test suite, the OpenID Connect code flow with PKCE on the server, the
per-user daily pipeline with per-user and global Mindcase budgets, `MAX_USERS`, and the admin Users page. The existing data
belongs to `soni@elitale.com`. A pre-migration backup is in `docker/backups/` (not committed).

Differences from the plan above: the password login was removed outright instead of kept behind a flag. The new-user timezone
is `SCHEDULE_TZ` and cannot be changed in the UI yet.

Not done (phase 5 and later):

- Per-user LLM metering and a daily token cap. Gemini cost is not yet limited per user, only Mindcase cost is.
- Rate limits on the expensive actions (expand niche, build tasks, write samples).
- Postgres row-level security as a second line of defence behind the scoped repositories.
- Account deletion, and a timezone setting.
- A separate Mindcase key for Daybook, so the dashboard total matches the ledger.
