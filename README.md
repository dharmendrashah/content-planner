# Daybook

A social media manager that gives you one post to make per platform each day.

It reads your niche, collects what is working on LinkedIn, X, Reddit, Instagram, TikTok, YouTube and Threads, ranks it, and hands you one task per platform: recreate the pattern of one strong post on each, in the format most likely to work there. You post it yourself and paste the link back. Daybook then tracks the result at 1 hour, 1 day, 3 days and 7 days, compares it with your own median, and rewrites a short playbook of what works for you.

It never posts for you and never rewrites its own code. What it learns lives in Postgres: embeddings, outcomes, bandit statistics and a versioned playbook.

## Run it

You need Docker, a Gemini API key, and either a [Mindcase](https://mindcase.co) API key (recommended, covers all seven platforms with no logins) or a Reddit script app plus throwaway accounts for the Scrapling collectors.

```bash
cp .env.example .env          # fill in the values
docker compose -f docker/compose.yml --env-file .env up -d --build
```

Open `https://<SITE_ADDRESS>` and sign in with Authentik. Create an OpenID Connect provider (confidential client, redirect URI `<PUBLIC_URL>/auth/callback`) and an application for it, then set the `AUTHENTIK_*` and `PUBLIC_URL` values in `.env`. Anyone with an Authentik account can sign in, up to `MAX_USERS`, and each person has their own niche, tasks and spending. For a local trial use `SITE_ADDRESS=localhost`, `COOKIE_SECURE=false` and `PUBLIC_URL=http://localhost:3000` (add that address's `/auth/callback` to the provider).

First run:

1. **Niche**: describe your niche and list a few accounts as `platform:handle`. Review what the AI expanded it into, then approve.
2. **Health**: press "Run now" per platform. With `MINDCASE_API_KEY` set there is nothing else to configure. Without it, Reddit needs `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` from <https://www.reddit.com/prefs/apps> (type "script"). Reddit blocks anonymous requests from servers.
3. Without Mindcase, X, Instagram, LinkedIn and TikTok need a logged-in session. Use a separate throwaway account. Export its Playwright storage state and copy it in: `docker compose -f docker/compose.yml cp x.json scrapling-mcp:/app/state/x.json`.
4. **Today**: press "Build today's tasks" or wait for 06:00 in `SCHEDULE_TZ`. You get one task per platform that has fresh posts; a platform without fresh posts is skipped and the page says why.

## Quality gates

Nothing reaches you unreviewed. Each step has cheap deterministic rules and then an LLM judge on a different model from the writer (`JUDGE_MODEL`):

- **Collection**: enough posts, recent, valid, with engagement numbers.
- **Relevance filter**: drops off-niche, engagement-bait and self-promotion posts before ranking.
- **Ranking**: penalises comment-gated bait, ignores posts with no traction, one finalist per author.
- **Brief**: the judge reviews every attempt and its fixes feed the next one (up to three). Hard rules reject copied wording, AI-sounding phrasing and any result, figure or experience stated as yours that you did not supply.

`pnpm --filter @planner/infrastructure live:coldbirds -- --secrets <env file> --report <out.md>` runs the whole pipeline against a real business and writes a report with every judge verdict. The first one is in `docs/live-runs/`.

## Embeddings

Set `EMBEDDING_PROVIDER` to `local` (default, free, runs in the worker), `gemini` (uses your Gemini key, no extra setup) or `openai`. All three produce 384-dimension vectors, so you can switch without a migration. Posts embedded by a different model are simply not compared until re-embedded.

Similarity scores differ a lot between models, so each embedder has its own near-duplicate threshold, measured with `pnpm --filter @planner/infrastructure live:embeddings -- --secrets <env file>` on 30 labelled pairs:

| Model | Threshold | Paraphrases caught | Distinct pairs wrongly flagged | Speed (64 texts) |
|---|---|---|---|---|
| Gemini `gemini-embedding-001` | 0.84 | 10 of 10 | 0 of 22 | about 1.4 s, over the network |
| Local `bge-small-en-v1.5` | 0.69 | 9 of 10 | 0 of 22 | about 0.4 s |
| OpenAI `text-embedding-3-small` | 0.90 | not measured | not measured | not measured |

Neither measured model can tell a post about Clay the tool from one about clay pottery: that kind of trap scored 0.77 on Gemini, above genuinely related posts at 0.76. Embeddings are used for similarity and de-duplication only. Relevance is decided by the LLM filter.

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

Verified: all domain, application and infrastructure logic (294 tests, including a full collect-to-playbook run against real Postgres with pgvector), the Docker images, migrations, the web app against Postgres, and the Scrapling MCP client against the real Scrapling container.

Not verified, because it needs live accounts or keys:

- The Scrapling mappers for X, TikTok, Instagram and LinkedIn use hand-built fixtures and have never run against a live session. The Mindcase collectors are verified against real API responses on all seven platforms, which is why they are the default when `MINDCASE_API_KEY` is set.
- Gemini output quality and the exact model id (`LLM_MODEL`, default `gemini-3.5-flash`).
- Reddit through the official API.
- Reading your own post's metrics after you paste the link. Mindcase can read a post by URL on six platforms (not Threads). That path is tested with real sample data but not on your own published post. If a read fails, the post is still recorded and the check retries.

Scraping logged-in platforms can break their terms and can get accounts restricted. That is why collection uses throwaway accounts and posting stays manual.
