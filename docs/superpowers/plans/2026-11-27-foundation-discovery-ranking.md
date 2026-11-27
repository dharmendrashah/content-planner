# Foundation, Discovery and Ranking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build sub-projects 0, 1 and 2 of the social media manager agent: a Dockerised TypeScript monorepo that collects niche posts from five platforms, ranks them, and produces one daily task with a recreation brief. Sub-projects 3 to 5 follow in `2026-11-27-ui-feedback-learning.md`.

**Architecture:** pnpm workspace. `domain` (pure) <- `application` (use cases and ports) <- `infrastructure` (Drizzle, Scrapling MCP client, Gemini, embedders, collectors). Two deployables, `web` and `worker`, share the packages. Postgres with pgvector is the only store and the job queue (pg-boss). Scrapling MCP runs as a sidecar container.

**Tech Stack:** TypeScript (strict), pnpm, Vitest, Zod 4, Drizzle ORM, pg, pg-boss, pgvector, Vercel AI SDK with `@ai-sdk/google`, `@modelcontextprotocol/sdk`, `@huggingface/transformers`, Testcontainers, Next.js, Tailwind, shadcn, OpenUI, Docker Compose, Caddy.

**Conventions for every task**
- TDD: failing test first, run it, minimal code, run it, commit.
- Dependency direction `infrastructure -> application -> domain`, enforced by ESLint.
- All external input is parsed with Zod at the boundary. No `any`.
- All user-facing copy (UI text, error messages shown to users, brief templates) goes through the `stop-slop` and `humanizer` skills before commit.
- Commit after every task with a conventional commit message.

---

## File structure

```
package.json, pnpm-workspace.yaml, tsconfig.base.json, eslint.config.mjs, vitest.workspace.ts
.env.example, .gitignore, .github/workflows/ci.yml
docker/{Dockerfile.app,compose.yml,Caddyfile,postgres-init.sql}
packages/domain/src/
  platform.ts            Platform enum, platform config
  post.ts                Post, MetricSnapshot, MediaType schemas
  niche.ts               NicheProfile schema
  scoring.ts             outlierRatio, engagementScore, zScore, stage-1 ranking
  bandit.ts              Thompson sampling over arms (seeded RNG)
  task.ts                Task, Brief schemas, status transitions
  similarity.ts          cosine, dedupe
packages/application/src/
  ports.ts               repository, collector, llm, embedder, clock, scrapling ports
  collect-posts.ts       CollectPosts use case
  rank-posts.ts          RankPosts use case (stage 1 + stage 2 + dedupe)
  build-daily-task.ts    BuildDailyTask use case
  expand-niche.ts        ExpandNiche use case
packages/infrastructure/src/
  config/env.ts          Zod env parsing
  db/{schema.ts,client.ts,migrations/}
  db/repositories/*.ts   Post, Snapshot, Task, Niche, CollectorRun repos
  scrapling/client.ts    typed MCP client wrapper
  llm/{gemini.ts,prompts/*.ts}
  embeddings/{local.ts,openai.ts,factory.ts}
  collectors/{reddit,tiktok,x,instagram,linkedin}/{collector.ts,mapper.ts,fixtures/}
  queue/{boss.ts,jobs.ts}
apps/worker/src/main.ts  registers pg-boss jobs
apps/web/                Next.js app (sub-project 3)
```

---

## Sub-project 0: Foundation

### Task 1: Workspace, strict TypeScript, lint, test tooling
**Files:** `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `vitest.workspace.ts`, each package's `package.json` and `tsconfig.json`.
- [ ] Write a failing test in `packages/domain/src/smoke.test.ts` (`expect(1 + 1).toBe(2)`) and run `pnpm test`; expect failure because tooling is missing.
- [ ] Add workspace, `tsconfig.base.json` with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`, `module: NodeNext`.
- [ ] Add ESLint flat config with `no-restricted-imports` zones: `domain` cannot import `application` or `infrastructure`; `application` cannot import `infrastructure`.
- [ ] Run `pnpm typecheck && pnpm lint && pnpm test`; expect pass. Remove the smoke test.
- [ ] Commit `chore: scaffold strict typescript workspace`.

### Task 2: Docker Compose and Postgres with pgvector
**Files:** `docker/compose.yml`, `docker/Dockerfile.app`, `docker/Caddyfile`, `.env.example`.
- [ ] Compose services: `postgres` (`pgvector/pgvector:pg17`), `migrate`, `web`, `worker`, `scrapling-mcp` (`pyd4vinci/scrapling`, command `mcp --http --host 0.0.0.0`, `SCRAPLING_MCP_AUTH_TOKEN`), `caddy`. Only `caddy` publishes ports.
- [ ] Run `docker compose -f docker/compose.yml config` and expect no errors.
- [ ] Commit `chore: add docker compose stack`.

### Task 3: Env validation
**Files:** `packages/infrastructure/src/config/env.ts`, `env.test.ts`.
- [ ] Test: missing `DATABASE_URL` throws a readable error; `EMBEDDING_PROVIDER` defaults to `local`; `openai` requires `OPENAI_API_KEY`.
- [ ] Implement `parseEnv(raw: Record<string, string | undefined>): Env` with Zod.
- [ ] Commit `feat: validate environment at startup`.

### Task 4: Database schema and migrations
**Files:** `packages/infrastructure/src/db/schema.ts`, `client.ts`, `db/migrations/`, `db/testing.ts`, `db/schema.test.ts`.
- [ ] Test using Testcontainers (`pgvector/pgvector:pg17`): migrate, insert a post with a 384-dim embedding, assert a cosine-nearest query returns it; assert the unique key on (platform, external_id) rejects duplicates.
- [ ] Implement tables from spec section 4 with Drizzle, plus `CREATE EXTENSION vector` in the first migration and an HNSW index on `posts.embedding` (cosine).
- [ ] Commit `feat: add database schema and migrations`.

---

## Sub-project 1: Discovery

### Task 5: Domain schemas
**Files:** `packages/domain/src/{platform,post,niche}.ts` and tests.
- [ ] Tests: `PostSchema` rejects negative metrics and unknown platform; `NicheProfileSchema` requires at least one keyword.
- [ ] Implement schemas and exported types. Metrics are optional numbers (`exactOptionalPropertyTypes`).
- [ ] Commit `feat(domain): add platform, post and niche schemas`.

### Task 6: Ports
**Files:** `packages/application/src/ports.ts`.
- [ ] Define `PostRepository`, `SnapshotRepository`, `NicheRepository`, `CollectorRunRepository`, `TaskRepository`, `Collector`, `LlmClient` (`generateObject<T>(schema, prompt)`), `Embedder` (`model`, `dimensions`, `embed(texts)`), `Clock`.
- [ ] Commit `feat(application): define ports`.

### Task 7: Repositories
**Files:** `packages/infrastructure/src/db/repositories/*.ts` and integration tests.
- [ ] Tests (Testcontainers): upsert is idempotent; `findSimilar` filters by `embedding_model`; snapshots are append-only.
- [ ] Implement Drizzle repositories behind the ports.
- [ ] Commit `feat(infra): add drizzle repositories`.

### Task 8: Embedders
**Files:** `packages/infrastructure/src/embeddings/{local,openai,factory}.ts` and tests.
- [ ] Tests: factory returns the right class per env; both report `dimensions === 384`; OpenAI request body includes `dimensions: 384` (mock `fetch`); local embedder is tested with a fake pipeline injected.
- [ ] Implement `LocalEmbedder` (`@huggingface/transformers`, `Xenova/bge-small-en-v1.5`, mean pooling, normalised) and `OpenAiEmbedder`.
- [ ] Commit `feat(infra): add local and openai embedders`.

### Task 9: Scrapling client
**Files:** `packages/infrastructure/src/scrapling/client.ts` and tests.
- [ ] Tests with an in-memory MCP server from `@modelcontextprotocol/sdk`: `get(url)` calls `make_request`; `openBrowser`, `fetch`, `networkRequests`, `close` call `browser_open`, `browser_fetch`, `browser_network_requests`, `close_session`; non-JSON tool output raises `ScraplingError`.
- [ ] Implement a typed wrapper using the Streamable HTTP client transport with a Bearer token.
- [ ] Commit `feat(infra): add scrapling mcp client`.

### Task 10: Reddit collector
**Files:** `collectors/reddit/{mapper,collector}.ts`, `fixtures/listing.json`, tests.
- [ ] Tests: mapper turns the fixture into valid `Post`s; invalid entries are counted, not thrown; collector builds `/r/<sub>/top.json?t=week` URLs from the niche profile.
- [ ] Implement.
- [ ] Commit `feat(collectors): add reddit collector`.

### Task 11: Shared collector contract suite
**Files:** `collectors/contract.ts`.
- [ ] `runCollectorContract(name, makeCollector, fixture)` asserts: returns `CollectedBatch`, every post passes `PostSchema`, `invalidCount` counted, never throws on malformed items, maps auth walls to `needs_login`.
- [ ] Apply to Reddit. Commit `test: add collector contract suite`.

### Task 12: TikTok, X, Instagram, LinkedIn collectors
Repeat Tasks 10 and 11 per platform in this order: TikTok, X, Instagram, LinkedIn. Each has a mapper with a fixture and a collector using a Scrapling browser session with `browser_network_requests` to capture internal API JSON. Fixtures are hand-built in each platform's documented shape and are labelled as unverified against live traffic until the `pnpm smoke:<platform>` script has been run by the user.
- [ ] One commit per platform.

### Task 13: CollectPosts use case and niche expansion
**Files:** `application/src/{collect-posts,expand-niche}.ts` and tests with in-memory fakes.
- [ ] Tests: one failing collector does not stop the others; each run writes a `collector_runs` row; posts are embedded and upserted; metrics become snapshots; `needs_login` is not retried.
- [ ] `ExpandNiche` turns a description plus seeds into a `NicheProfile` draft through `LlmClient`.
- [ ] Commit `feat(application): add collect-posts and expand-niche`.

### Task 14: Queue and worker
**Files:** `infrastructure/src/queue/*`, `apps/worker/src/main.ts`.
- [ ] Test: scheduling registers one cron job per platform and a daily build-task job (Testcontainers).
- [ ] Commit `feat(worker): schedule collection and daily task jobs`.

---

## Sub-project 2: Ranking and Daily Task

### Task 15: Scoring
**Files:** `domain/src/{scoring,similarity}.ts` and tests.
- [ ] Tests: `outlierRatio(views, authorMedian)`; weighted engagement ranks shares and comments above likes; age decay lowers older posts; z-score within a platform window; `dedupe` removes cosine > threshold.
- [ ] Implement pure functions. Commit `feat(domain): add scoring`.

### Task 16: Bandit
**Files:** `domain/src/bandit.ts` and tests.
- [ ] Tests with a seeded RNG: converges toward the higher-reward arm; exploration floor picks other arms about 20% of the time; excludes unhealthy platforms; cold start rotates.
- [ ] Implement Beta-Bernoulli Thompson sampling with reward clamped to [0, 1]. Commit `feat(domain): add bandit`.

### Task 17: RankPosts use case
**Files:** `application/src/rank-posts.ts` and tests.
- [ ] Tests: stage 1 keeps the top 15; stage 2 scores with a fake LLM; final ordering uses configured weights; candidates similar to the last N own posts are dropped.
- [ ] Commit `feat(application): add rank-posts`.

### Task 18: Enrichment agent
**Files:** `application/src/enrich-post.ts`, `infrastructure/src/scrapling/enrichment-tools.ts` and tests.
- [ ] Tests: domain allowlist enforced; output parsed with Zod; injection text in the page body does not change the output schema.
- [ ] Commit `feat: add enrichment agent`.

### Task 19: Brief writer and BuildDailyTask
**Files:** `domain/src/task.ts`, `application/src/build-daily-task.ts`, `infrastructure/src/llm/prompts/brief.ts` and tests.
- [ ] Tests: exactly one task per day (idempotent); platform from the bandit; brief validates against `BriefSchema`; brief includes a source reference and never contains a verbatim run of 12 or more words from the source text.
- [ ] Commit `feat(application): add build-daily-task`.

### Task 20: Gemini LlmClient
**Files:** `infrastructure/src/llm/gemini.ts` and tests.
- [ ] Tests with a mocked AI SDK model: schema-valid output returns; invalid output retries once then throws `LlmOutputError`.
- [ ] Commit `feat(infra): add gemini llm client`.

---

## Later sub-projects

See `2026-11-27-ui-feedback-learning.md` once written: UI with Next.js, shadcn and OpenUI, the paste-link feedback loop, metric snapshots, lift computation, bandit rewards from outcomes, weekly playbook job.

## Self-review notes

- Spec sections 3, 4, 5, 6, 7, 10, 11 map to Tasks 1 to 20. Spec sections 8 and 9 map to the later plan.
- Types used across tasks: `Post`, `MetricSnapshot`, `NicheProfile`, `Collector`, `CollectedBatch`, `LlmClient`, `Embedder`, `Brief`, `Task`. They are all defined in Tasks 5, 6 and 19.
- This plan lists test cases and signatures per task rather than the full code of every step, because the code is written during execution under TDD. That is a deliberate trade-off to keep the plan reviewable.
