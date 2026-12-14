# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Backend technical exam (task: `docs/Test/Draper-BE- technical exam.pdf`). Express 5, plain JavaScript (CommonJS) with JSDoc types, MySQL 8.4 through `mysql2` only (no ORM). Two independent parts:

1. **Part 1:** an in-memory caching middleware with request coalescing, demonstrated on `GET /test`.
2. **Part 2:** an ingestion pipeline that links provider events to Provider 2 (the source of truth), with a manual-matching table shared by all providers.

Requirements live in `docs/spec/be-slidelines-assignmnet.spec.md` (ids `BE-FR-x`). The approved implementation plan is `docs/backend-plan.md`. Trade-offs are in `DECISIONS.md`; keep it updated when behaviour changes.

## Commands

```bash
npm run docker:db          # MySQL only, waits until healthy (needed by integration tests and npm run dev)
npm run db:migrate         # apply migrations/*.sql to DATABASE_URL
npm run dev                # node --watch; seeds Provider 2 from data/*.csv at startup
npm run docker:up          # mysql + backend (backend migrates, then starts); docker:down to stop
npm run lint && npm run format:check
npm test                   # unit + integration, --runInBand, real MySQL test DB
npm run test:unit          # no DB needed
npx jest tests/unit/similarity.test.js            # one file
npx jest tests/integration/pipeline.test.js -t "parallel"   # one test by name (needs docker:db)
npm run smoke              # the exam's axios script: two concurrent GET /test on port 3000
npm run db:explain         # seeds ~200k rows in the TEST DB, prints EXPLAIN ANALYZE, then truncates
npm run openapi:export     # regenerate docs/openapi.json; rerun after any route or schema change
```

Docker commands must go through the npm scripts (they pass `--env-file .env.${APP_ENV:-dev}`; there is no `.env`).

## Environment

Only `.env.dev`, `.env.stage`, `.env.prod` exist (gitignored, never add others). `APP_ENV` picks the file. Everything is validated with Zod in `src/common/config/env.schema.js`, and the app fails fast at boot; `DATABASE_URL` is required. Tests use `TEST_DATABASE_URL` (name must contain `test`) from `.env.dev`. `tests/setup/global-setup.js` creates and migrates it, and `tests/helpers/reset-db.js` truncates between tests.

## Architecture

- **Composition root:** `src/container.js` wires every class by manual constructor injection; `createContainer(overrides)` accepts test doubles. `src/app.js` builds the app without listening; `src/server.js` seeds Provider 2 then listens.
- **Layers per module** (`src/modules/<feature>/`): routes → controller (HTTP only) → service (logic) → repository (the only code that runs SQL). Request validation is `common/middleware/validate.js` with Zod schemas, exposed as `req.validated`. Each module registers its OpenAPI paths in `common/openapi/build-document.js`.
- **Database:** one pool singleton, `getPool()` in `src/common/db/pool.js` (`timezone: 'Z'`, `-FOUND_ROWS` so `affectedRows` counts only real inserts/changes). Multi-statement work goes through `withTransaction` (`common/db/transaction.js`, retries deadlocks and lock-wait timeouts); repository methods take an optional `conn` for this. Parameterized SQL only. Migrations are numbered SQL files with a checksum: never edit an applied migration, add a new file.
- **Indexes:** the only extra index is `idx_p2_events_start_time`. Do not add an index without the user's approval; verify with `npm run db:explain`.

### Part 1: cache (`src/common/middleware/cache.js`, `common/cache/memory-cache.store.js`)

- Opt-in per route through `src/common/config/cache.config.js`, keyed by `"METHOD /exact/path"`.
- The cache key is the method plus `originalUrl`. Only 2xx responses are stored, captured by wrapping `res.send`.
- Coalescing applies only when `ttlMs > 60000`. The check and the leader registration happen in one synchronous tick. Followers share the leader's response, errors included.
- Storage is an LRU on a `Map`, capped by `CACHE_MAX_BYTES`. TTL is sliding with an absolute `maxAgeMs` cap.

### Part 2: pipeline (`src/modules/pipeline/`)

`PipelineService.buildGraph` declares named steps with dependencies, executed by `common/pipeline/run-steps.js`:

- `parseProviderFile`, `loadP2Snapshot` and `loadResolvedMaps` run in parallel.
- `resolveParticipants`, then `matchEvents` (it runs the P2 time-range query, because that needs the parsed times), then `persist` (one transaction for the whole run), then `summarize`.

Matching rules, all tunable in `pipeline.config.js`:

- **Names:** normalized and token-sorted (`common/normalize/name.js`), then a Levenshtein ratio. A name is auto-resolved only when the best score is above 90 **and** at least 5 points ahead of the second best. Otherwise a `pending` row is written to `manual_matching`, keyed by normalized name, never by provider.
- **Events:** an event matches when both contenders form the same unordered pair and the times are within **5 minutes** inclusive. This is a deliberate user override of the exam's 30 minutes. The closest event wins; a tie stays unmatched.
- **Status:** each event gets exactly one status: `matched`, else `manual_review` (an unresolved participant), else `unmatched`. Invalid rows are logged and counted, never stored.
- **Idempotency:** `UNIQUE (provider, external_id)` + upsert, and `UNIQUE (normalized_name)`. `PATCH /manual-matches/:id` resolves with a conditional `UPDATE ... WHERE status='pending'`, so a race gives 409.

Expected result for `data/provider1_events.json` on a fresh DB: total 14, matched 1, manualReview 7, unmatched 6, invalid 0, newManualNames 7 (0 on re-run).

## Conventions

- **Comments:** JSDoc only (one sentence) on exported functions and methods in services, repositories, middleware, config and utils. No other comments.
- **Errors:** errors go through the `AppError` hierarchy and the central `error-handler.js`. The JSON shape is `{ error: { code, message, details?, requestId } }`.
- **Do not modify:** `docs/spec/` (owned by the spec workflow), `docs/Test/` or the PDFs. The PDF contains office credentials; never copy them anywhere.
- **Data files:** `data/` holds the input files and is excluded from Prettier; keep them byte-identical to `docs/Test/`.
