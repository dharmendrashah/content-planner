# Deploying Daybook to Google Cloud

Project `automate-linkedin-511215`, region `asia-south1` (Mumbai).

| Part | Runs on |
| --- | --- |
| Web app (Next.js) | Cloud Function `daybook-web`, public. People sign in with Authentik (see below). |
| Worker | Cloud Function `daybook-tick`, private. Cloud Scheduler calls it every five minutes. |
| Database | The existing Cloud SQL server, database `planner`. No new instance. |
| Settings | Secret Manager, plus plain variables on the functions. |
| Deploys | GitHub Actions, signed in through Workload Identity Federation (no key file). |

## How it works

- **Frontend.** Next.js serves login, the API routes and server actions. The signed-in app is a client-side React Router app mounted on one optional catch-all route (`apps/web/src/app/(app)/[[...slug]]`). Each page's data comes from a React Router loader that calls a typed server function in `apps/web/src/app/data.ts`, and mutations revalidate the loaders. The Ask page streams with the AI SDK (`useChat` and a UI message stream).
- **Web.** OpenNext has no Google Cloud adapter, so the web function runs Next's own `standalone` server and forwards each request to it (`scripts/functions/web-index.cjs`). The package is built with pnpm's `hoisted` linker so `node_modules` has no symlinks. Local embeddings are left out (Gemini embeddings are used), which keeps it near 30 MB.
- **Worker.** A function cannot hold the long-running pg-boss worker. Instead `tick` runs whatever is due: tracking jobs whose time has come, the Sunday playbook, and the daily pipeline. It collects from 05:00 and builds at 06:00 in `SCHEDULE_TZ`. Each part is safe to repeat, so a missed tick is made up for on the next one.
- **Database.** Functions reach Cloud SQL over its socket (`/cloudsql/...`), so no authorized network rules are needed. Migrations run in CI through the Cloud SQL Auth Proxy.

## One-time setup

```sh
gcloud auth login            # an account that can administer the project
sh infra/gcp/bootstrap.sh    # APIs, service accounts, secrets, Workload Identity, GitHub variables
```

The script reads `.env` and the database server from the staging `secrets.env`. It writes secrets straight to Secret Manager and never prints them. Cloud-only differences from `.env`: `COOKIE_SECURE=true`, and `DATABASE_URL` points at Cloud SQL, database `planner`.

The org restricts IAM members to its own domain, which blocks a public URL. Bootstrap sets a **project-only** exception for `iam.allowedPolicyMemberDomains` so `daybook-web` can allow `allUsers`. The worker stays private. Run with `ALLOW_PUBLIC_WEB=0` to skip it.

## Deploy

Push to `main`. CI runs, then `deploy` migrates the database, deploys both functions, points Cloud Scheduler at the worker and checks the login page.

Run by hand: build the bundles as in `.github/workflows/deploy.yml`, then `sh infra/gcp/deploy.sh`.

## Release

Tag a commit `vX.Y.Z` and push the tag. `release` publishes a GitHub release with generated notes and the two function bundles.

## Not available in the cloud

The Scrapling container is not deployed. Collection uses Mindcase. The only loss is Reddit comment enrichment for a source post, which the task builder already tolerates.

## Custom domain: daybook.elitale.com

Cloud Run does not allow custom domain mappings in `asia-south1`, and `elitale.com`'s DNS is on Cloudflare, so a small
Cloudflare Worker (`infra/cloudflare`) sits in front of the function. It forwards each request to the function's
`run.app` address, tells the app which public host was used (so server actions pass their origin check), and rewrites
redirects back to the public name. It is free at this traffic.

```sh
cd infra/cloudflare
npx wrangler login      # approve in the browser
npx wrangler deploy     # creates the Worker, the DNS record and the certificate for daybook.elitale.com
```

If the function is ever redeployed under a different `run.app` address, update `ORIGIN_HOST` in `wrangler.toml`.
The `run.app` address keeps working too. Sign-in always returns to `PUBLIC_URL`, so people who open the `run.app` address end up on the custom domain.

## Sign-in and users

Daybook signs people in with the Authentik at `auth.staging.elitale.com`. The provider and application are described in `infra/authentik/daybook.yaml`: a confidential OpenID Connect client `daybook`, whose redirect URIs are exact matches of `https://daybook.elitale.com/auth/callback`, the `run.app` address and `http://localhost:3000`.

- The client secret is the Secret Manager secret `AUTHENTIK_CLIENT_SECRET`. The other settings are GitHub variables: `AUTHENTIK_ISSUER`, `AUTHENTIK_CLIENT_ID`, `PUBLIC_URL`, `OWNER_EMAIL`, and optionally `MAX_USERS` (default 10), `GLOBAL_DAILY_BUDGET_INR` (default 150) and `ADMIN_GROUP` (default `daybook-admins`). Add `AUTHENTIK_CLIENT_SECRET` to the `SECRETS_PRESENT` variable.
- Anyone with an Authentik account can sign in and gets their own niche, tasks, playbook and spending. Past `MAX_USERS` active people, new accounts wait. Admins (members of `daybook-admins`) can let people in or suspend them on the Users page.
- Data from before accounts existed belongs to `OWNER_EMAIL`. The migration gives it to a placeholder account, `migrate` points that account at `OWNER_EMAIL`, and the owner claims it by signing in as an admin. Nobody can claim it with only the email.
- Every person's collection is capped at `MINDCASE_DAILY_BUDGET_INR` a day, and all people together at `GLOBAL_DAILY_BUDGET_INR`.
- Signing out ends the Daybook session and uses the provider's invalidation flow. With the default flow, Authentik's own session stays, so signing in again does not ask for a password.
