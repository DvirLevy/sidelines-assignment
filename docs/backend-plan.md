# Backend Plan: Part 1 (Caching middleware)

Status: Approved 2026-12-14
Spec: `docs/spec/be-slidelines-assignmnet.spec.md`. Covers BE-FR-1..7, BE-FR-20, BE-FR-21.
Out of scope (Part 2, later): BE-FR-8..19, MySQL, pipeline.

## Agreed adaptations (override init-backend house rules)
- **JavaScript (CommonJS)**, not TypeScript. Types expressed with JSDoc (`@typedef`, `@param`, `@returns`). No `tsc`, no typescript-eslint, no swc. Jest runs plain JS.
- **No database at all**: no Prisma, no MySQL, no migrations, no DB env vars. `/health` returns `200 { status: "ok" }` with no DB check.
- **docker-compose.yml has only the `backend` service.**
- Everything else from init-backend applies: Express 5, Zod (env validation + OpenAPI via `@asteasolutions/zod-to-openapi`), Winston + request id, helmet, cors, JSON body limit, graceful shutdown, ESLint flat + Prettier, Jest + Supertest, env files `.env.dev/.env.stage/.env.prod` selected by `APP_ENV`, OpenAPI export to `docs/openapi.json`, JSDoc rules.

## Module tree
```
src/
  app.js                 createApp(container): express app, no listen
  server.js              listen on env.PORT, graceful shutdown (SIGTERM/SIGINT)
  container.js           createContainer(overrides?): manual DI
  common/
    config/env.schema.js  Zod: APP_ENV(dev|stage|prod), PORT(3000), LOG_LEVEL, CORS_ORIGINS, CACHE_MAX_BYTES (positive int, default 52428800)
    config/env.js         dotenv .env.${APP_ENV ?? 'dev'} (quiet, no override), parse once, fail fast
    config/cache.config.js central map: { 'GET /test': { ttlMs: 300000, maxAgeMs: 900000 } }
    cache/memory-cache.store.js
    middleware/cache.js
    middleware/request-id.js, middleware/request-logger.js
    errors/app-error.js, errors/error-handler.js
    logger/logger.js, logger/request-context.js
    openapi/registry.js, openapi/build-document.js
  modules/
    test/test.routes.js, test.controller.js, test.service.js, test.openapi.js
    health/health.routes.js, health.controller.js
scripts/export-openapi.js   writes docs/openapi.json without env/server
scripts/smoke-test.js       the exam's axios script verbatim (axios as devDependency)
tests/unit/memory-cache.store.test.js
tests/integration/cache.middleware.test.js
tests/integration/test-route.test.js
DECISIONS.md, README.md, Dockerfile, docker-compose.yml, .dockerignore, .gitignore, .prettierrc, eslint.config.mjs, jest.config.js
.env.dev, .env.stage, .env.prod (gitignored)
```

## Endpoints
| Method/Path | Response | Covers |
|---|---|---|
| GET /test | 200 `{ "random": integer 0..9999 }` after the service delay (2000 ms) | BE-FR-7 |
| GET /health | 200 `{ "status": "ok" }` | house |
| GET /docs, GET /openapi.json | Swagger UI / document | house |

Error JSON shape (central error handler): `{ "error": { "code": string, "message": string, "requestId": string } }`; unknown errors → 500 `INTERNAL_ERROR`, no internals leaked; unknown routes → 404 `NOT_FOUND`.

## TestService (BE-FR-7)
- `class TestService { constructor({ delayMs = 2000 } = {}) }`, method `generateRandomNumber()`: `await sleep(delayMs)`; return `Math.floor(Math.random() * 10000)` (exam code).
- Controller: `res.json({ random: await service.generateRandomNumber() })`.
- `createContainer(overrides)` allows tests to inject a TestService with small delay / call counter / throwing behavior.

## MemoryCacheStore (BE-FR-2, 3, 4, 20)
- One instance per app, created in container, shared by all cached routes.
- `constructor({ maxBytes, now = Date.now })`.
- Internal `Map<key, entry>`; insertion order = LRU order (oldest first).
- Entry: `{ status, headers, body: Buffer, size, createdAt, lastAccessAt, ttlMs, maxAgeMs }`.
- `size = body.length + Buffer.byteLength(JSON.stringify(headers))`.
- `get(key)`: if missing → undefined. If `now >= lastAccessAt + ttlMs` or `now >= createdAt + maxAgeMs` → delete (adjust total), return undefined. Else set `lastAccessAt = now`, delete + re-set (move to MRU end), return entry.
- `set(key, {status, headers, body, ttlMs, maxAgeMs})`: compute size; if `size > maxBytes` → do not store, return false. If key exists remove it first. Evict from the oldest end until `total + size <= maxBytes`. Insert, update total. All synchronous.
- `maxAgeMs` defaults to `3 * ttlMs` when omitted in config.
- Expose `size` (bytes) and `count` getters for tests.

## Cache middleware (BE-FR-1, 3, 5, 6, 21)
- `createCacheMiddleware({ store, config, logger })`, registered globally in app.js before routes.
- Route config lookup: `config[`${req.method} ${req.path}`]`; not found → `next()` untouched.
- Cache key: `${req.method} ${req.originalUrl}` (full URL incl. query).
- Hit → replay stored status, headers, body (`res.status(...).set(...).send(body)`), handler not called.
- Miss: capture by wrapping `res.send`: record the final body when it is a string or Buffer (res.json calls send internally; capture the serialized string, ignore the object pass), plus `res.statusCode` and `res.getHeaders()` minus `x-request-id`, `set-cookie`, `content-length`, `etag`, `date`. On `finish`: if 2xx → `store.set(...)`.
- Coalescing only when `ttlMs > 60000` (strict). In-flight `Map<key, Promise<captured|null>>` owned by the middleware instance.
  - Lookup in store and in-flight + registering self as leader happen in the same synchronous tick (no await in between).
  - Followers `await` the leader promise and replay the same status/headers/body (including non-2xx/500 error responses).
  - Leader resolves with the captured response on `finish`; on `close` without a captured response resolves `null` → followers call `next()` and run the handler themselves.
  - In-flight entry deleted in both paths (finally).
- TTL ≤ 60000: no in-flight map, each miss runs the handler; 2xx still stored.
- Non-2xx never stored. Errors flow through the central error handler; since its response goes through `res.send`, followers get the same error response.

## Concurrency guarantees
| Operation | Guarantee | Mechanism |
|---|---|---|
| Concurrent identical miss, TTL > 60 s | exactly one handler execution | synchronous check-and-register of leader |
| Leader errors / aborts | no stuck waiters, no leaked in-flight entry | delete in finally on finish/close; null → followers run handler |
| Store insert / evict | total ≤ CACHE_MAX_BYTES always | size accounting in the same synchronous mutation |

## Tests
Unit (`memory-cache.store.test.js`, fake clock):
- LRU: A, B stored, get A, store C over limit → B evicted.
- evict until fits (multiple evictions); total ≤ maxBytes after every set.
- entry larger than maxBytes → not stored, store unchanged.
- sliding: TTL 100, hits every 80 → still served; no hit for 150 → miss.
- maxAge cap: TTL 100, maxAge 250, hits every 80 → miss at ≥ 250.
- overwrite same key adjusts total.

Integration (supertest on `createApp(createContainer(overrides))`, test config map injected):
- 5 parallel `GET /test` → identical `random`, handler call count 1.
- sequential second call within TTL → same value, count 1.
- `?a=1` vs `?a=2` → separate entries (count 2).
- route with ttlMs 60000 exactly: 2 parallel → count 2.
- route not in config → never cached.
- handler throws with 3 parallel waiters → all 3 get identical 500 body; next request runs handler again (count 2).
- 404 response not cached.
- `CACHE_MAX_BYTES` invalid (e.g. `0`, `abc`) → env schema parse throws.
- `/health` 200.

Smoke: `npm run smoke` = `node scripts/smoke-test.js` against a running server prints `Passed: Both responses are equal`.

## Docker
- `Dockerfile`: `node:24-alpine` (verify current LTS); stage `deps`: `npm ci --omit=dev`; runtime: copy node_modules, `src/`, `package.json`, `USER node`, `EXPOSE 3000`, `CMD ["node","src/server.js"]`.
- `docker-compose.yml`: single service `backend` (build ., `env_file: .env.${APP_ENV:-dev}`, `environment: APP_ENV: ${APP_ENV:-dev}`, ports `${PORT:-3000}:3000`, healthcheck `wget -qO- http://localhost:3000/health`, `restart: unless-stopped`). Part 2 will add `mysql`.
- `.dockerignore`: node_modules, .git, tests, docs, .env.*.
- Scripts: `docker:up` = `docker compose --env-file .env.${APP_ENV:-dev} up -d --build`, `docker:down`, `docker:logs`.

## npm scripts
`dev` (node --watch src/server.js), `start`, `test`, `test:unit`, `test:integration`, `lint`, `format`, `format:check`, `smoke`, `openapi:export`, `docker:up`, `docker:down`, `docker:logs`.

## DECISIONS.md (initial content, Part 1)
JS over house TS; central config map exact-path lookup (no param routes); sliding TTL + maxAge cap (default 3×TTL); CACHE_MAX_BYTES + hand-written Map LRU vs lru-cache; coalescing strictly > 60 000 ms; errors shared not cached; leader abort → followers re-run; lazy expiry (no timer); per-process cache (no cross-container sharing). Sections: "What I'd do with more time", "Where I didn't trust the AI" (leave a heading with one honest placeholder line for the user to fill).

## Trade-offs
1. Exact-path config lookup vs per-route middleware (params unsupported).
2. Own Map-based LRU vs `lru-cache` dependency.
3. Leader abort → followers rerun vs fail all.
4. Lazy expiry vs sweep timer.
5. JS vs house TypeScript (user decision).

## ADAPT
None for Part 1.

---

# Backend Plan: Part 2 (Event-matching pipeline, MySQL)

Status: Approved 2026-12-14 (plan + index list)
Spec: `docs/spec/be-slidelines-assignmnet.spec.md` — covers BE-FR-8..19, BE-FR-22. Mode: EXTEND (Part 1 code stays; its tests must keep passing). Overlay: `~/.claude/skills/init-db-mysql`.

## Agreed adaptations
- JavaScript (CommonJS, JSDoc types) as in Part 1 — all overlay `.ts` examples become `.js`; no `tsx`, no TypeScript.
- MySQL 8.4 in Docker Compose via `mysql2/promise` only (no ORM). Numbered SQL migrations.
- Synchronous run inside the request (no job/202), files are small and the spec requires the summary in the response.
- Invalid provider rows: logged (row index + reason) and counted as `invalid`; NOT stored (no ingest_rejects table).
- No blocking key: fuzzy scoring in app code against all contenders (small data).
- Whole-file reads (no streaming); P2 CSVs parsed with `csv-parse/sync`.
- Data files copied from `docs/Test/` to `data/` (repo root). `docs/Test` untouched.

## Module tree (new)
```
data/provider1_events.json, data/provider2_events.csv, data/provider2_contenders.csv   (copied)
migrations/0001_init.sql
scripts/migrate.js            runner: schema_migrations(version PK, checksum CHAR(64), applied_at), GET_LOCK('schema_migrations',60), checksum check, one-off connection multipleStatements:true (only createConnection in repo). Exports runMigrations(url) for tests; CLI uses DATABASE_URL.
scripts/explain.js            npm run db:explain: against TEST_DATABASE_URL, seeds 100k p2_events (+ needed contenders), 100k provider_events, 5k manual_matching; ANALYZE TABLE; prints EXPLAIN ANALYZE for Q4, Q5, Q6 (as the equivalent SELECT by unique key), Q9; truncates afterwards.
src/common/db/pool.js         getPool()/closePool(); the ONLY createPool. flags: ['-FOUND_ROWS'], timezone 'Z', charset utf8mb4_0900_ai_ci, connectionLimit DB_POOL_SIZE.
src/common/db/transaction.js  withTransaction(pool, work) with retry on 1213/1205 (max 3, jittered).
src/common/db/mysql-errors.js mapping per overlay table (ER_DUP_ENTRY→409, 1452→400 VALIDATION_ERROR when input-driven, 1213/1205 after retries→503); never leak sqlMessage.
src/common/normalize/name.js  normalizeName (NFKD, strip combining marks, lowercase, remove ', other non [a-z0-9] → space, collapse) and tokenSortKey (normalized tokens sorted, joined by space).
src/common/pipeline/run-steps.js  runSteps(graph, ctx): graph = { stepName: { deps: [...], run: async (results, ctx) => value } }; each step starts as soon as its deps resolve; independent steps run concurrently; logs step start/end with duration; first failure rejects the run.
src/modules/reference/p2.repository.js, p2-seed.service.js   BE-FR-10: at startup reads DATA_DIR/provider2_contenders.csv + provider2_events.csv, computes normalized_name (tokenSortKey of first+' '+last), upserts in chunks (contenders first, then events).
src/modules/pipeline/ pipeline.routes.js, .controller.js, .schemas.js, .openapi.js, pipeline.service.js (the step graph), provider-file.parser.js, participant-resolver.js, event-matcher.js, similarity.js, provider-events.repository.js, pipeline-runs.repository.js
src/modules/manual-matches/ routes, controller, service, repository, schemas, openapi
src/modules/health/          now checks DB: SELECT 1 → 200 {status:'ok', db:'up'}; failure → 503 {status:'error', db:'down'}
tests/setup/global-setup.js  admin URL: validate test DB name ^[A-Za-z0-9_]*test[A-Za-z0-9_]*$, CREATE DATABASE IF NOT EXISTS, runMigrations(TEST_DATABASE_URL)
tests/helpers/reset-db.js    truncate all except schema_migrations (overlay snippet)
```
Startup (server.js): getPool → p2SeedService.load() → listen. Shutdown: server.close then closePool. Docker backend command: `node scripts/migrate.js && node src/server.js`.

## Migration 0001_init.sql (ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci)
- p2_contenders: contender_id VARCHAR(32) PK, first_name VARCHAR(128) NOT NULL, last_name VARCHAR(128) NOT NULL, normalized_name VARCHAR(255) NOT NULL.
- p2_events: event_id VARCHAR(32) PK, start_time_utc DATETIME NOT NULL, home_contender_id VARCHAR(32) NOT NULL FK, away_contender_id VARCHAR(32) NOT NULL FK (ON DELETE RESTRICT), INDEX idx_p2_events_start_time (start_time_utc).
- provider_events: id BIGINT UNSIGNED AUTO_INCREMENT PK, provider VARCHAR(32), external_id VARCHAR(64), participant1_name VARCHAR(255), participant2_name VARCHAR(255), participant1_contender_id VARCHAR(32) NULL FK, participant2_contender_id VARCHAR(32) NULL FK, start_time_utc DATETIME, match_status ENUM('matched','unmatched','manual_review'), p2_event_id VARCHAR(32) NULL FK, updated_at DATETIME; UNIQUE uq_provider_events_provider_external (provider, external_id); CHECK ((match_status = 'matched') = (p2_event_id IS NOT NULL)).
- manual_matching: id BIGINT UNSIGNED AUTO_INCREMENT PK, normalized_name VARCHAR(255) COLLATE utf8mb4_bin NOT NULL UNIQUE, raw_name VARCHAR(255), first_seen_provider VARCHAR(32), suggested_contender_id VARCHAR(32) NULL FK, suggested_score DECIMAL(5,2) NULL, status ENUM('pending','resolved') NOT NULL DEFAULT 'pending', p2_contender_id VARCHAR(32) NULL FK, created_at DATETIME NOT NULL, resolved_at DATETIME NULL; CHECK ((status = 'resolved') = (p2_contender_id IS NOT NULL)).
- pipeline_runs: id BIGINT UNSIGNED AUTO_INCREMENT PK, provider VARCHAR(32), file VARCHAR(255), status ENUM('running','succeeded','failed'), total/matched/unmatched/manual_review/invalid/new_manual_names INT UNSIGNED NOT NULL DEFAULT 0, error_message VARCHAR(500) NULL, started_at DATETIME NOT NULL, finished_at DATETIME NULL.
All FKs ON DELETE RESTRICT. **Approved indexes: only `idx_p2_events_start_time`** plus PKs, the two UNIQUE keys and the FK-implicit indexes. Nothing else.

## Endpoints
- POST /pipeline/run — body Zod: provider `^[a-z0-9_-]{1,32}$`, file string 1..255. Resolve `path.resolve(DATA_DIR_ABS, path.relative('data', file))`? NO: resolve `path.resolve(process.cwd(), file)` and require it to be inside `path.resolve(process.cwd(), DATA_DIR)` (path.relative not starting with '..' and not absolute) → else 400 INVALID_FILE_PATH; missing → 404 FILE_NOT_FOUND; JSON parse error or top-level not array → 422 PARSE_ERROR. 200 `{ runId: string, provider, file, total, matched, unmatched, manualReview, invalid, newManualNames, durationMs }`.
- GET /manual-matches?status=pending|resolved (optional) → 200 `{ items: [{ id: string, rawName, normalizedName, firstSeenProvider, suggestedContenderId, suggestedScore: number|null, status, p2ContenderId, createdAt, resolvedAt }] }` ORDER BY id.
- PATCH /manual-matches/:id body `{ p2ContenderId }` → 200 item; FK 1452 → 400 VALIDATION_ERROR; conditional update affectedRows 0 → row missing 404 NOT_FOUND, else 409 ALREADY_RESOLVED.
All in OpenAPI (build-document registers them).

## Pipeline step graph (pipeline.service.js) — BE-FR-16
```
parseProviderFile ─┐
loadP2Snapshot ────┼─► resolveParticipants ─► matchEvents ─► persist ─► summarize
loadResolvedMaps ──┘
```
Note: loadP2Snapshot needs the time range of the file; to keep it independent of parsing, it loads all contenders (Q3) and the events query (Q4) runs with the range computed from... → DECISION: loadP2Snapshot loads contenders only; the events range query (Q4) runs inside `matchEvents` with [minStart − 5 min, maxStart + 5 min] of the valid parsed rows. Keep the three step-1 steps independent.
- Before graph: insert pipeline_runs row (running). After: update counts + succeeded; on error update failed + error_message (truncated 500) and rethrow.
- parseProviderFile: read + JSON.parse; row Zod: event_id string non-empty, start_time ISO-8601 string WITH offset (Z or ±hh:mm) → Date (UTC), participants array length exactly 2 of { id string, full_name non-empty string }. Invalid → logger.warn({ rowIndex, reason }) + invalid++. Duplicate event_id in file → last wins + warn.
- resolveParticipants: per distinct name: key = tokenSortKey(name). If resolved manual mapping for key → that contender. Else score vs every contender: similarity = (1 − levenshtein(a,b)/max(len a, len b)) × 100 on tokenSortKeys. Resolve iff best > 90 AND (best − second) ≥ 5 (second = 0 if only one contender). Constants FUZZY_MIN_SCORE=90, FUZZY_MIN_GAP=5 in pipeline config module. Unresolved → manual candidate { normalized_name: key, raw_name, first_seen_provider, suggested_contender_id: best id, suggested_score: best rounded 2dp }.
- matchEvents: MATCH_WINDOW_MINUTES=5. Event with ≥1 unresolved participant → manual_review. Else candidates = P2 events with the same unordered contender pair and |Δ| ≤ 5 min (inclusive). None → unmatched. Closest wins; tie on |Δ| at the minimum → unmatched + warn.
- persist (one withTransaction): manual rows `INSERT ... VALUES ? ON DUPLICATE KEY UPDATE id = id` → newManualNames = affectedRows (pool flag -FOUND_ROWS; verify by test). Provider events `INSERT ... VALUES ? AS new ON DUPLICATE KEY UPDATE <all mutable cols> = new.<col>` in chunks of INGEST_BATCH_SIZE.
- summarize: total = valid + invalid rows; counts per status.

## Concurrency (each gets a parallel integration test)
| Operation | Guarantee | Mechanism |
|---|---|---|
| P2 startup seed | idempotent | upsert on PK |
| Same file, two runs in parallel | no duplicate provider_events | UNIQUE(provider, external_id) + upsert |
| Same unresolved name | one manual row | UNIQUE normalized_name + ON DUP KEY UPDATE id=id |
| Resolve same row twice in parallel | one 200, one 409 | conditional UPDATE WHERE id=? AND status='pending' |
| Deadlock | retried | withTransaction 3 retries on 1213/1205 |

## Planned queries (approved) and indexes
Q1/Q2 seed upserts (PK); Q3 full contenders; Q4 p2_events BETWEEN (idx_p2_events_start_time); Q5 resolved mappings (scan, small); Q6 provider_events upsert (UNIQUE); Q7 manual upsert (UNIQUE); Q8 pipeline_runs PK; Q9 manual list by status (scan, small); Q10 conditional update by PK; Q11 SELECT 1.
Rejected: manual_matching(status), provider_events(match_status), p2_contenders(normalized_name).

## Docker / env
- compose: `mysql` (mysql:8.4, env_file .env.${APP_ENV:-dev}, ports ${MYSQL_PORT:-3306}:3306, volume mysql-data, healthcheck mysqladmin ping, retries 20) + `backend` (depends_on mysql service_healthy, environment DATABASE_URL pointing at host `mysql`, volume ./data:/app/data:ro, command `sh -c "node scripts/migrate.js && node src/server.js"`). Dockerfile copies `migrations/` and `scripts/migrate.js`.
- scripts: docker:db (`up -d mysql`), db:migrate, db:explain, existing docker:up/down/logs.
- env (all three files + Zod schema + README table): MYSQL_ROOT_PASSWORD, MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD, MYSQL_PORT=3306, DATABASE_URL (mysql://), TEST_DATABASE_URL (db name contains test), TEST_DATABASE_ADMIN_URL (root, no db), DB_POOL_SIZE=10, INGEST_BATCH_SIZE=1000, DATA_DIR=data.
- Jest: integration project gets globalSetup; integration tests run --runInBand; each file closePool in afterAll; resetDatabase in beforeEach. Part 1 integration tests must not require the DB (keep using the container overrides) — if createContainer now needs the pool, make it lazy so Part 1 tests still pass.

## Tests
Unit: normalize (OBrien→sean obrien, Anna-Lena, Müller, van der Berg); similarity + resolver (Pedro Gomez → manual, Sean OBrien → c-105, duplicate normalized contenders → manual by gap); matcher (exactly 5 min match, 5:01 no, tie → unmatched, Marco vs Luca Rossi no, home/away swap ok); runSteps (independent steps overlap, dependent waits, failure rejects); parser (bad offset/missing field/1 participant → invalid; dup event_id last wins).
Integration (real MySQL): seed 24/23 and idempotent; provider1 → total 14, matched 1, manualReview 7, unmatched 6, invalid 0, newManualNames 7; rerun → same counts, newManualNames 0, provider_events count 14, manual rows 7; two parallel runs → 14 rows; PATCH Pedro Gomez → c-111, then run provider3 (copy of provider1 written to a temp file inside DATA_DIR during the test) → Pedro Gomez not manual, newManualNames 0 for it; parallel PATCH → one 200 one 409; PATCH unknown contender → 400; path traversal → 400; missing file → 404; invalid JSON → 422; pipeline_runs row succeeded with counts; health 200.

## DECISIONS.md additions
5-minute window (user override of exam's 30, with the expected impact: provider1 1/7/6); P2 loaded once at startup; fuzzy rule >90 + gap ≥5 token-sorted Levenshtein; per-event summary; invalid rows logged not stored; synchronous run; no blocking key; resolutions apply to future runs only; MySQL via mysql2, no ORM.

## Trade-offs
1. Sync run vs job/202. 2. No blocking key. 3. Whole-file reads. 4. Invalid rows logged only. 5. Future-runs-only reuse.
