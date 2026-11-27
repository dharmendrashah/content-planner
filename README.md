# Daybook

A social media manager that gives you one post to make each day.

It reads your niche, collects what is working on LinkedIn, X, Reddit, Instagram and TikTok, ranks it, and hands you one task: recreate the pattern of one strong post, for the platform most likely to work for you. You post it yourself and paste the link back. Daybook then tracks the result at 1 hour, 1 day, 3 days and 7 days, compares it with your own median, and rewrites a short playbook of what works for you.

It never posts for you and never rewrites its own code. What it learns lives in Postgres: embeddings, outcomes, bandit statistics and a versioned playbook.

## Run it

You need Docker, a Gemini API key, and a Reddit script app (free, see below).

```bash
cp .env.example .env          # fill in the values
docker compose -f docker/compose.yml --env-file .env up -d --build
```

Open `https://<SITE_ADDRESS>` and sign in with `ADMIN_PASSWORD`. For a local trial use `SITE_ADDRESS=localhost` and `COOKIE_SECURE=false`.

First run:

1. **Niche**: describe your niche and list a few accounts as `platform:handle`. Review what the AI expanded it into, then approve.
2. **Health**: press "Run now" per platform. Reddit needs `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` from <https://www.reddit.com/prefs/apps> (type "script"). Reddit blocks anonymous requests from servers.
3. X, Instagram, LinkedIn and TikTok need a logged-in session. Use a separate throwaway account. Export its Playwright storage state and copy it in: `docker compose -f docker/compose.yml cp x.json scrapling-mcp:/app/state/x.json`.
4. **Today**: press "Build today's task" or wait for 06:00 in `SCHEDULE_TZ`.

## Layout

```
apps/web            Next.js UI (Tailwind, shadcn, OpenUI on the Ask page)
apps/worker         pg-boss jobs: collect, build task, track metrics, update playbook
packages/domain     pure rules: scoring, bandit, task states, schemas
packages/application use cases and the ports they depend on
packages/infrastructure Postgres, Scrapling client, Gemini, embedders, collectors
docker/             Dockerfile, Compose, Caddyfile
docs/superpowers/   design spec and implementation plan
```

Dependencies point inward: `infrastructure -> application -> domain`. ESLint enforces it.

## Develop

```bash
pnpm install
pnpm check        # typecheck, lint, tests
pnpm test         # integration tests start a pgvector container, so Docker must be running
```

## What is verified and what is not

Verified: all domain, application and infrastructure logic (192 tests, including a full collect-to-playbook run against real Postgres with pgvector), the Docker images, migrations, the web app against Postgres, and the Scrapling MCP client against the real Scrapling container.

Not verified, because it needs live accounts or keys:

- The X, TikTok, Instagram and LinkedIn mappers use fixtures built from each platform's documented response shape. Expect to adjust them the first time you run against a real session. A failed mapping shows as "Layout changed" on the Health page.
- Gemini output quality and the exact model id (`LLM_MODEL`, default `gemini-3.5-flash`).
- Reddit through the official API.
- Reading your own post's metrics from X, Instagram, LinkedIn and TikTok after you paste the link. If a read fails, the post is still recorded and the check retries.

Scraping logged-in platforms can break their terms and can get accounts restricted. That is why collection uses throwaway accounts and posting stays manual.
