# Backend: Caching Middleware (Part 1) and Event-Matching Pipeline (Part 2)

Express 5 service (plain JavaScript, CommonJS) with two independent parts:

1. A per-route in-memory caching middleware that coalesces concurrent identical requests, demonstrated on `GET /test`.
2. An ingestion pipeline (MySQL 8.4, `mysql2` only) that links a provider's sports events to Provider 2 (the source of truth) and sends names it cannot match with confidence to a manual-matching table.

## How the cache works

- Opt-in per route through one config map, `src/common/config/cache.config.js`, keyed by `"METHOD /exact/path"` (`ttlMs`, optional `maxAgeMs`, default `3 x ttlMs`). Routes not in the map are untouched.
- Cache key = method + full URL including the query string. Only 2xx responses are stored.
- Expiry is sliding (every hit extends the entry) with an absolute `maxAgeMs` cap. Expiry is lazy (checked on read).
- Total size is capped by `CACHE_MAX_BYTES`, least recently used entries are evicted first; an entry larger than the cap is served but not stored.
- When `ttlMs > 60000`, identical requests that arrive while the first is still being processed wait for it and get the same response (same status and body, errors included). With `ttlMs <= 60000` every concurrent miss runs the handler.

## How the pipeline works (Part 2)

- At startup the service upserts Provider 2 contenders and events from `data/provider2_contenders.csv` and `data/provider2_events.csv` (idempotent, once per start).
- `POST /pipeline/run { provider, file }` runs named steps with declared dependencies (`src/modules/pipeline/pipeline.service.js`, `buildGraph`): `parseProviderFile`, `loadP2Snapshot` and `loadResolvedMaps` run in parallel, then `resolveParticipants`, `matchEvents`, `persist` (one transaction) and `summarize`.
- A name resolves to a contender through a resolved manual mapping, or a fuzzy match (normalized, token-sorted Levenshtein ratio) only when the best score is above 90 and at least 5 points ahead of the second best. Otherwise a `pending` row is created once per normalized name with the best suggestion.
- An event matches a Provider 2 event when both contenders resolve to the same pair (any order) and the start times are within 5 minutes (inclusive); the closest wins, an exact tie stays `unmatched`. Event status: `matched`, else `manual_review` (an unresolved participant), else `unmatched`.
- Re-running a file never duplicates rows (`UNIQUE (provider, external_id)` plus upsert). Invalid rows are logged and counted in `invalid`, not stored.
- `file` is relative to the repo root and must stay inside `DATA_DIR`.

See `DECISIONS.md` for the trade-offs.

## Getting started

```bash
npm ci
```

Create the env files you need (they are gitignored): `.env.dev`, `.env.stage`, `.env.prod`. `APP_ENV` (`dev` | `stage` | `prod`, default `dev`) is a shell variable that selects which file is loaded: `.env.${APP_ENV}`. Variables already present in the process environment (Docker, CI) win over the file; a missing file is not an error.

### Environment variables

| Variable                  | Required      | Example                                                       | Description                                                                                         |
| ------------------------- | ------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `APP_ENV`                 | no (dev)      | `dev`                                                         | `dev`, `stage` or `prod`; selects the env file and the log format (`dev` is colorized, others JSON) |
| `PORT`                    | no (3000)     | `3000`                                                        | HTTP port (the smoke test expects 3000)                                                             |
| `LOG_LEVEL`               | no (info)     | `debug`                                                       | `error`, `warn`, `info`, `http`, `debug`, `silent`                                                  |
| `CORS_ORIGINS`            | no            | `http://localhost:5173`                                       | Comma-separated allowed origins; empty = none                                                       |
| `CACHE_MAX_BYTES`         | no (52428800) | `52428800`                                                    | Positive integer, total cache size cap in bytes (50 MB). Invalid values stop the app at startup     |
| `MYSQL_ROOT_PASSWORD`     | docker        | `root_dev_password`                                           | Root password of the `mysql` container (also used by the test setup)                                |
| `MYSQL_DATABASE`          | docker        | `slidelines`                                                  | Database created by the `mysql` container                                                           |
| `MYSQL_USER`              | docker        | `slidelines`                                                  | Application user created by the `mysql` container                                                   |
| `MYSQL_PASSWORD`          | docker        | `slidelines_dev`                                              | Password of the application user                                                                    |
| `MYSQL_PORT`              | no (3306)     | `3306`                                                        | Host port published by the `mysql` container                                                        |
| `DATABASE_URL`            | yes           | `mysql://slidelines:slidelines_dev@localhost:3306/slidelines` | `mysql://` URL of the application database. In compose it is overridden to host `mysql`             |
| `TEST_DATABASE_URL`       | tests         | `mysql://root:...@localhost:3306/slidelines_test`             | Test database; its name must contain `test`. Tests and `db:explain` truncate it                     |
| `TEST_DATABASE_ADMIN_URL` | tests         | `mysql://root:...@localhost:3306`                             | Root URL without a database, used to create the test database                                       |
| `DB_POOL_SIZE`            | no (10)       | `10`                                                          | `connectionLimit` of the single MySQL pool                                                          |
| `INGEST_BATCH_SIZE`       | no (1000)     | `1000`                                                        | Rows per multi-row insert                                                                           |
| `DATA_DIR`                | no (data)     | `data`                                                        | Directory (relative to the working directory) holding provider files; `file` must stay inside it    |

Variables are validated at startup (`src/common/config/env.schema.js`); the app fails fast if one is invalid.

Example `.env.dev`:

```
APP_ENV=dev
PORT=3000
LOG_LEVEL=debug
CORS_ORIGINS=http://localhost:5173
CACHE_MAX_BYTES=52428800
MYSQL_ROOT_PASSWORD=root_dev_password
MYSQL_DATABASE=slidelines
MYSQL_USER=slidelines
MYSQL_PASSWORD=slidelines_dev
MYSQL_PORT=3306
DATABASE_URL=mysql://slidelines:slidelines_dev@localhost:3306/slidelines
TEST_DATABASE_URL=mysql://root:root_dev_password@localhost:3306/slidelines_test
TEST_DATABASE_ADMIN_URL=mysql://root:root_dev_password@localhost:3306
DB_POOL_SIZE=10
INGEST_BATCH_SIZE=1000
DATA_DIR=data
```

### Run locally

```bash
npm run docker:db           # starts only MySQL and waits until it is healthy
npm run db:migrate          # applies migrations/*.sql to DATABASE_URL
npm run dev                 # node --watch, uses .env.dev; seeds Provider 2 data at startup
APP_ENV=stage npm start     # uses .env.stage
```

### Run in Docker

```bash
npm run docker:up           # builds and starts mysql + backend (the backend migrates, then starts)
curl localhost:3000/health
npm run docker:logs
npm run docker:down
APP_ENV=stage npm run docker:up
```

Always use the npm scripts (or `docker compose --env-file .env.<env> ...`): there is no `.env`, so compose needs `--env-file` to interpolate `${PORT}`. Env files are not baked into the image; compose injects them at runtime.

### Smoke test

With the server running on port 3000:

```bash
npm run smoke
```

It sends two concurrent `GET /test` requests (the script from the exam) and prints `Passed: Both responses are equal`.

## Endpoints

- `GET /test`: waits 2 s and returns `{ "random": 0..9999 }` (cached 5 minutes, sliding, capped at 15 minutes).
- `POST /pipeline/run`: body `{ "provider": "provider1", "file": "data/provider1_events.json" }`; 200 `{ runId, provider, file, total, matched, unmatched, manualReview, invalid, newManualNames, durationMs }`. Errors: 400 `VALIDATION_ERROR` / `INVALID_FILE_PATH`, 404 `FILE_NOT_FOUND`, 422 `PARSE_ERROR`.
- `GET /manual-matches?status=pending|resolved`: `{ items: [...] }` ordered by id.
- `PATCH /manual-matches/:id` body `{ "p2ContenderId": "c-111" }`: 200 the resolved item; 400 unknown contender, 404 unknown id, 409 `ALREADY_RESOLVED`.
- `GET /health`: `{ "status": "ok", "db": "up" }`, or 503 `{ "status": "error", "db": "down" }`.
- `GET /docs` (Swagger UI), `GET /openapi.json`.
- API contract file: `npm run openapi:export` writes `docs/openapi.json` (no server or env needed). Commit it and re-run after any endpoint or schema change.

Errors use one JSON shape: `{ "error": { "code", "message", "requestId" } }` (validation errors add `details`: `[{ path, message }]`). Every response carries `x-request-id`.

## Quality

```bash
npm run lint
npm run format:check
npm run docker:db           # integration tests need MySQL running
npm test                    # unit + integration (real MySQL, test database created and migrated automatically)
npm run db:explain          # seeds ~200k rows in the test database and prints EXPLAIN ANALYZE of the planned queries
```
