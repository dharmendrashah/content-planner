# Social Media Manager Agent: Design

Date: 2026-11-27
Status: Approved by the user. Decisions in section 12 are confirmed.

## 1. Goal

An autonomous, agentic social media manager, deployed with Docker on a VM. Each day it gives the user **one task**: recreate (the pattern of, never the wording of) a trending niche post on the platform most likely to perform. The user posts it manually and pastes the link back. The system then tracks the result and learns what performs.

Platforms: LinkedIn, X, Reddit, Instagram (Reels), TikTok.

Non-goals:
- Auto-posting to any platform (ban risk; the human posts).
- Reading other people's trial reels or trial accounts (not public). Only the user's own trial and main accounts are measured.
- Self-modifying code. The system updates data (bandit stats, playbook, embeddings), never its own code.
- A graph database. Relationships are shallow and Postgres handles them.

## 2. Sub-project decomposition

Each sub-project gets its own plan and build cycle, in this order.

| # | Sub-project | Delivers |
|---|---|---|
| 0 | Foundation | pnpm workspace, strict TS, Docker Compose (web, worker, postgres+pgvector, scrapling-mcp), migrations, test tooling, CI |
| 1 | Discovery | Niche profile, collectors, normalizer, embeddings, posts in Postgres |
| 2 | Ranking and Daily Task | Two-stage ranker, bandit, enrichment agent, brief writer, one task per day |
| 3 | UI | Today, Niche, Health pages; Ask-the-agent chat with OpenUI |
| 4 | Feedback loop | Link paste, own-post scraping or API, metric snapshots, outcomes |
| 5 | Learning | Lift computation, bandit from outcomes, weekly playbook job, Performance and Playbook pages |

Sub-projects 0 to 2 are specified in detail here. 3 to 5 are specified at the level needed to keep 0 to 2 compatible, and will get their own plans once 0 to 2 produce real data.

## 3. Architecture

### 3.1 Containers (Docker Compose)

| Container | Role |
|---|---|
| `web` | Next.js App Router: UI and route handlers |
| `worker` | Same codebase, different entrypoint. Runs pg-boss jobs |
| `postgres` | Single store, with the `pgvector` extension. Also the job queue (pg-boss), so no Redis |
| `scrapling-mcp` | Official Scrapling image, HTTP MCP transport, holds browser sessions in a volume |
| `migrate` | One-shot Drizzle migration run before `web` and `worker` |
| `caddy` | Reverse proxy and TLS. The only exposed port |

`worker` and `scrapling-mcp` are on the internal network only.

### 3.2 Code layout (pnpm workspace, strict TypeScript)

```
apps/
  web/                Next.js UI and route handlers
  worker/             job runner entrypoint
packages/
  domain/             entities, Zod schemas, scoring and bandit functions. No IO.
  application/        use cases and the ports they depend on
  infrastructure/     Drizzle repos, ScraplingClient, LlmClient, Embedder, collectors
  ui/                 shadcn components and the OpenUI component library
docker/               Dockerfiles, compose files, Caddyfile
docs/                 specs and plans
```

Dependency rule: `infrastructure -> application -> domain`. Enforced by ESLint import restrictions. Use cases depend only on interfaces (`PostRepository`, `Collector`, `LlmClient`, `Embedder`, `Clock`), never on Drizzle, Scrapling or an LLM SDK directly.

### 3.3 Principles

- SOLID through ports and adapters, with no framework inside `domain` or `application`.
- KISS: one database, one queue (Postgres), two deployables, one codebase.
- YAGNI: no Redis, no event bus, no Prometheus, no microservices. Learning starts as SQL plus one LLM job.

### 3.4 TypeScript settings

`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`. No `any`. Every external input (env, scraped JSON, LLM output, HTTP bodies) is parsed with Zod at the boundary.

## 4. Data model

Embeddings capture meaning, so only text is embedded (post text, hooks, transcripts). Numbers stay in ordinary columns. Agents combine both: similar in content and high in lift.

| Table | Purpose |
|---|---|
| `niche_profiles` | Versioned: description, keywords, hashtags, subreddits, seed_accounts, voice_notes, approved_at |
| `accounts` | The user's accounts. `platform`, `handle`, `kind` (`main` or `trial`) |
| `posts` | All posts, collected and own. `source` (`collected` or `own`), platform, external_id, url, author_handle, author_followers, text, media_type, posted_at, first_seen_at, `embedding vector(384), embedding_model`. Unique on (platform, external_id) |
| `post_metric_snapshots` | Append-only. post_id, captured_at, views, likes, comments, shares, saves, reach (all nullable) |
| `post_analyses` | post_id, hook_type, format, topic, structure (jsonb), scores (jsonb) |
| `tasks` | date, platform, source_post_id, brief (jsonb), status, strategy_arm (jsonb), playbook_id, published_post_id, skip_reason |
| `playbooks` | version, content (markdown), derived_from_range, created_at, active |
| `collector_runs` | platform, started_at, finished_at, status, item_count, invalid_count, error |

The user's own published post is a `posts` row with `source = 'own'`, linked from its task. Trial and main accounts use the same tables. Bandit statistics are a SQL view over outcomes, not a table.

## 5. Daily flow

1. **Collect** (scheduled, per platform): collector gets posts and metrics, maps and validates them, embeds the text and stores everything.
2. **Rank** stage 1 (deterministic) then stage 2 (LLM).
3. **Build task**: bandit picks platform and format, the best unused candidate is chosen, the enrichment agent deepens it, the brief writer produces the brief using the playbook and similar past outcomes.
4. **User acts** in the UI: posts manually, pastes the link or skips with a reason.
5. **Track**: the worker records the own post and snapshots its metrics at about +1h, +24h, +72h and +7d.
6. **Learn**: lift versus the account baseline is computed, and a weekly job rewrites the playbook.

## 6. Collectors and Scrapling

```ts
interface Collector {
  platform: Platform
  collect(plan: CollectionPlan): Promise<CollectedBatch>
}
```

Each collector has a thin fetch step using `ScraplingClient` and a pure mapper from raw platform JSON to a domain `Post`. `ScraplingClient` is a small typed wrapper over the MCP HTTP client, so no collector touches MCP directly. Exact Scrapling MCP tool names must be verified against the pinned version during sub-project 1.

| Platform | Method | Login |
|---|---|---|
| Reddit | Official OAuth API (free app-only token) when `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` are set. Anonymous public JSON is the fallback, but Reddit blocks it from most servers (confirmed 403 on 2026-11-27, including through the stealth browser) | App credentials, no user login |
| TikTok | Stealth browser on hashtag and search pages, parse embedded page JSON | Mostly no |
| X | Logged-in session, capture internal timeline and search API responses | Yes |
| Instagram | Logged-in session on hashtag and Reels pages. Own insights via Graph API where possible | Yes |
| LinkedIn | Logged-in session, low volume content search | Yes |

Build order: Reddit, TikTok, X, Instagram, LinkedIn.

Sessions: the user logs in once and imports cookies. They persist in a Docker volume on `scrapling-mcp`. Collection uses a separate throwaway account, never the user's real accounts. Own-account metrics use official APIs wherever they exist.

### Failure handling

- One platform failing never blocks the others.
- Each run writes a `collector_runs` row. Statuses: `ok`, `needs_login` (auth wall, no retry, UI alert), `rate_limited` (backoff), `layout_changed` (too many items fail Zod validation), `failed`.
- Per-platform daily request budget, concurrency 1, jittered delays.
- The bandit only considers healthy platforms.

### Enrichment agent safety

Scraped content is untrusted. The agent gets read-only fetch tools restricted to platform domains and must return Zod-validated structured output. It has no write or command tools.

### Collector tests

A shared contract test suite that every collector passes, mapper tests on recorded fixtures, and a manual `pnpm smoke:<platform>` script against the live site that never runs in CI.

## 7. Ranking and task generation

### Stage 1 (pure functions)

- Primary signal: **outlier ratio**, the post's views or engagement divided by the author's own median.
- Engagement is weighted (comments, shares and saves above likes), age-adjusted and z-scored within each platform over a trailing 14-day window.
- Weights live in config. The top 15 per platform advance.

### Stage 2 (LLM)

- Rubric 0 to 10: niche fit, hook strength, recreatability, freshness. Output is Zod-validated JSON at low temperature.
- Candidates too similar to each other or to the user's last N posts (cosine similarity in pgvector, threshold in config) are dropped.

### Task builder

1. A Thompson-sampling bandit picks platform and format. Reward is lift versus baseline. Exploration floor is 20%. Only healthy platforms are eligible. During cold start it rotates platforms.
2. Best unused candidate on that platform.
3. Enrichment agent fetches full text, comments and transcript.
4. Brief writer receives the source analysis, niche and voice, the active playbook and the outcomes of the most similar past own posts.
5. Brief (Zod-validated): hook, beat-by-beat structure, what to change, script and shot list for video, caption, suggested posting time, metric to watch.
6. The brief recreates the pattern, never the wording, and records the inspiration source.

Task lifecycle: `pending -> posted -> measured -> learned`, or `skipped` or `expired`.

## 8. Learning

- **Reward**: log-lift versus the account's median, counted at +72h, with a partial early read at +24h and finalised at +7d.
- **Agent tools** (typed, read-only, via a read-only DB role, no free-form SQL): `findSimilarPosts(text, platform, minLift)`, `getOutcomes(filters)`, `getTrending(platform)`, `getPlaybook()`.
- **Weekly playbook job**: the LLM reads SQL aggregates plus the best and worst posts and proposes changes. Each rule must cite task IDs as evidence. Rules backed by fewer than N posts are labelled hypotheses. The new version activates automatically, the UI shows the diff, and revert is one click.
- Expect slow statistical learning at one post a day over five platforms. Early value comes from the playbook and deliberate exploration. Trial reels give faster, cleaner reach signals.

## 9. UI (sub-project 3)

Next.js, Tailwind, shadcn.

| Page | Purpose |
|---|---|
| Today | The task, the brief with copy buttons, "I posted it" (paste link) and "Skip" (reason) |
| Niche | Enter description and seeds, review the LLM-expanded profile, approve |
| Performance | Lift over time by platform, format and hook, trial vs main reach |
| Playbook | Versions, diffs, revert |
| Health | Collector status, `needs_login` alerts, cookie import |
| Ask the agent | Chat over the typed tools |

OpenUI (Thesys) is used only on **Ask the agent**, with a small whitelist of shadcn-backed components (Card, Table, Chart, Metric, Tabs, Button) built via `defineComponent` and `createLibrary`. The core workflow pages are plain deterministic shadcn.

Auth: single user, session cookie, credentials from env, HTTPS via Caddy.

## 10. Deployment and operations

- CI builds one image per app and pushes it to a registry. The VM pulls and runs `docker compose up -d`.
- `migrate` runs Drizzle migrations before `web` and `worker`.
- Postgres on a named volume, with a nightly `pg_dump` copied off the VM.
- Env validated with Zod at startup, and the app refuses to boot on invalid config.
- Logs: structured (pino). Operational visibility: `collector_runs`, job tables and the Health page.

## 11. Testing and quality gates

- Vitest unit tests for `domain` (no mocks).
- Use-case tests in `application` with in-memory fakes.
- Integration tests in `infrastructure` against real Postgres with pgvector via Testcontainers.
- Collector contract and fixture tests, as above.
- Playwright e2e for the Today flow once the UI exists.
- CI gates: typecheck, lint (including import boundaries), tests, build. All must pass before merge.

## 12. Decisions

Each sits behind an interface or env var, so changing one does not rework the architecture.

| Decision | Default | Reason |
|---|---|---|
| LLM access | Vercel AI SDK behind `LlmClient`. **User confirmed Gemini** (`@ai-sdk/google`), model chosen by env | Provider-agnostic, works with OpenUI |
| Embeddings | **User confirmed both**, selected by `EMBEDDING_PROVIDER=local\|openai`. Fixed dimension **384**. Local: in-process `@huggingface/transformers` with `bge-small-en-v1.5` (384 native). OpenAI: `text-embedding-3-small` with `dimensions: 384` | Both fit one `vector(384)` column. Vectors from different models are not comparable, so `posts.embedding_model` records the model and similarity queries filter on it |
| Git | **User confirmed.** Repo initialised, work committed | |
| Build scope | **User confirmed.** Implement as much of the project as possible, using stop-slop and humanizer on all user-facing copy and the taste skills (impeccable, better-ui) on the UI | |
| ORM and migrations | Drizzle | Typed SQL, supports pgvector, light |
| Job queue | pg-boss | Uses the existing Postgres |
| Test DB | Testcontainers | Real pgvector in tests |
| Reverse proxy | Caddy | Automatic TLS, tiny config |
| Package manager | pnpm | Workspaces |

## 13. Risks

- **Platform terms and bans.** Scraping logged-in platforms violates some terms of service and may get accounts restricted. Mitigations: throwaway collection accounts, low request budgets, manual posting. The risk is accepted by the user.
- **Layout drift.** Collectors will break periodically. Mitigations: validation at the boundary, `layout_changed` status, isolation per platform, fixtures.
- **Slow learning.** See section 8.
- **Prompt injection from scraped content.** See section 6.

## 14. Implementation notes (added after the build)

- Scrapling MCP tool names and argument shapes were read from `scrapling/core/ai/server.py` and checked live against the `pyd4vinci/scrapling` image: auth (401 without the token), `make_request`, and a full `browser_open`/`browser_fetch`/`close_session` cycle all work through `ScraplingMcpClient`.
- Reddit anonymous access fails from the test machine. `RedditApiClient` rewrites `www.reddit.com` URLs to `oauth.reddit.com` with an app-only bearer token, so the collector, reader and enricher are unchanged.
- The X, TikTok, Instagram and LinkedIn mappers are tested against hand-built fixtures in each platform's documented shape. They have not been run against live traffic. Run `capturedJson` on a real session and compare before trusting them.
- Decision change: TypeScript is pinned to 6.0.x because `typescript-eslint` does not yet support 7.x.
- **Mindcase** (added 2026-11-27) is now the preferred collector and own-post reader. It covers LinkedIn, X, Reddit, Instagram, TikTok, YouTube and Threads with no logins or ban risk, at about $0.002 to $0.005 per post. `Platform` grew from five to seven. The Scrapling collectors remain as the fallback when no Mindcase key is set.
- **Judges** (added 2026-11-27): rule checks plus an LLM judge on a different model at every step. A live run on a real business found, and the fixes now prevent: invented first-person results, off-niche keyword collisions, comment-gated bait outranking real posts, and negligible-traction posts ranked as proven. See `docs/live-runs/2026-11-27-coldbirds.md`.
- **One task per platform per day** (changed 2026-11-27 at the user's request, replacing one task per day). `tasks` is unique on (date, platform). The bandit now chooses only the format within each platform. Reward signals are per platform and format, so they stay clean; the cost is up to seven posts a day to make.
