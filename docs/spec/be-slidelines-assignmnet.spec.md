# Backend Spec: Sidelines Group BE Technical Exam

Status: Approved
Source: `docs/Draper-BE- technical exam.pdf` (Part 1 + Part 2), read 2026-12-14; data files in `docs/Test/` (`provider1_events.json`, `provider2_events.csv`, `provider2_contenders.csv`)
Tags: `[stated]` written in the task, `[inferred]` derived (reason given), `[agreed]` decided with the user.

## Overview
One Node.js/Express service with two independent parts:
1. **Part 1**: a per-route, in-memory caching middleware that coalesces concurrent identical requests, demonstrated on `GET /test`.
2. **Part 2**: an ingestion pipeline (MySQL) that links a provider's sports events to Provider 2 (the source of truth). It is triggered by a POST endpoint, persists to a database, and sends participants it can't match with confidence to a manual-matching table.

## Scope
**In:**
- Caching middleware, per-route configuration, request coalescing, `/test` route.
- POST endpoint that triggers the pipeline for one provider file.
- Pipeline with explicit, dependency-ordered steps (parallel where independent).
- DB tables for Provider 2 contenders and events, provider events, and manual matching.
- A small API for a person to list and resolve manual-matching rows.
- `DECISIONS.md`.

**Explicitly out:**
- Any frontend/UI (backend-only exam).
- Distributed/shared cache across processes (the task says "in-memory").
- Fetching provider data from remote APIs (input is local files under `data/`).

## Functional requirements

### Part 1: Caching middleware

### BE-FR-1 Opt-in per-endpoint caching `[stated]`
Caching applies only to endpoints configured to support it, each with its own cache duration (TTL).
Configuration is a **central config map** keyed by `"<METHOD> <route path>"`, e.g. `{ "GET /test": { ttlMs: 300000, maxAgeMs: 900000 } }`, read by one global middleware; routes not in the map pass through untouched. `[agreed]`
- Given route `A` is configured with caching and route `B` is not, When each is called twice, Then `A`'s second call is served from cache (handler runs once) and `B`'s handler runs twice.

### BE-FR-2 Shared in-memory store `[stated]`
All cached routes use one shared in-memory cache instance within the process.
- Given two different cached routes, When both are called, Then both entries live in the same cache store (inspectable in tests).

### BE-FR-3 Cache key = method + full URL `[stated]`
The cache key combines the HTTP method and the full URL, including the query string.
- Given `GET /test?a=1` is cached, When `GET /test?a=2` arrives, Then it is a cache miss and the handler runs.
- Given `GET /test?a=1` is cached, When `GET /test?a=1` arrives within the TTL, Then the cached body and status are returned and the handler does not run.

### BE-FR-4 Sliding expiry with absolute cap `[agreed]`
Each entry has `expiresAt = lastAccess + ttlMs` (sliding: every hit pushes it forward) and never lives longer than `createdAt + maxAgeMs`. If `maxAgeMs` is omitted it defaults to `3 × ttlMs`. An entry past either limit is a miss.
- Given TTL 100 ms and a cached entry, When the same request arrives after 150 ms with no hit in between, Then the handler runs again.
- Given TTL 100 ms and maxAge 250 ms, When hits arrive every 80 ms, Then the entry keeps being served until 250 ms after creation, and the next request after that runs the handler.

### BE-FR-5 Concurrent request coalescing (TTL > 1 minute) `[stated]`
For routes whose configured `ttlMs` is greater than 60 000 (strictly), identical requests (same key) that arrive while the first is still processing wait for it and receive the same response. The handler runs exactly once.
- Given `/test` is configured with TTL > 60 s and no cache entry exists, When 2 (or N) `GET /test` requests are sent concurrently, Then all responses carry the same `random` value and `generateRandomNumber` runs once.

### BE-FR-6 No coalescing for TTL ≤ 1 minute `[stated]`
For routes with `ttlMs` ≤ 60 000 (60 000 exactly included), concurrent identical requests are not coalesced: each in-flight miss runs the handler. Caching after completion still applies.
- Given a route with TTL 30 s and no cache entry, When 2 identical requests are sent concurrently, Then the handler runs twice.

### BE-FR-7 `/test` sample route `[stated]`
`GET /test` sleeps 2 s (`generateRandomNumber` as given) and returns JSON `{ "random": <integer 0..9999> }`. It is in the cache config map with `ttlMs` 300 000 (5 min, > 1 minute so coalescing is active) `[agreed]`.
- Given the server runs on port 3000, When the provided axios test script runs, Then it prints `Passed: Both responses are equal`.

### BE-FR-20 Memory limit with LRU eviction `[agreed]`
Total cache size is capped by env `CACHE_MAX_BYTES` (default 52 428 800 = 50 MB). An entry's size is its body bytes plus serialized headers. When storing an entry would exceed the cap, entries are evicted in least-recently-used order (a hit counts as a use) until it fits. A single entry larger than the cap is served but not cached.
- Given `CACHE_MAX_BYTES=1000` and entries A (400 B, oldest use), B (400 B), When C (400 B) is stored, Then A is evicted, B and C remain, and total size ≤ 1000.
- Given `CACHE_MAX_BYTES=1000`, When a 2000 B response is produced, Then it is returned to the client and the cache is unchanged.
- Given `CACHE_MAX_BYTES` is not a positive integer, When the server starts, Then it fails fast with a clear config error. `[inferred: invalid env must not silently disable the limit]`

### BE-FR-21 Errors are shared, never cached `[agreed]`
Only 2xx responses are cached. If the handler errors or returns non-2xx, all coalesced waiters receive that same status and body, nothing is stored, and the in-flight entry is removed so the next request runs the handler again.
- Given the handler throws while 3 identical requests wait, Then all 3 get the same 500 response and the 4th request (after) runs the handler again.
- Given the handler returns 404, Then the response is not cached.

### Part 2: Event-matching pipeline

### BE-FR-8 Pipeline trigger endpoint `[stated]`
`POST /pipeline/run` `[agreed]` triggers the pipeline for one provider file. Body: `{ "provider": "provider1", "file": "data/provider1_events.json" }`. `file` is resolved relative to the repo root and must stay inside `data/` `[agreed]`.
- Given a valid body, When POST is called, Then the pipeline runs to completion and the response is 200 with the run summary (BE-FR-15).
- Given a body missing `provider` or `file`, or `provider` not matching `^[a-z0-9_-]{1,32}$`, Then 400 `VALIDATION_ERROR`. `[inferred: input validation for a stated endpoint]`
- Given `file` = `../.env.dev` (resolves outside `data/`), Then 400 `INVALID_FILE_PATH`. `[agreed]`
- Given `file` does not exist inside `data/`, Then 404 `FILE_NOT_FOUND`. `[inferred]`
- Given `file` is not valid JSON / not an array, Then 422 `PARSE_ERROR`. `[inferred]`

### BE-FR-9 Provider-agnostic format `[stated]`
Provider-1's file format is parsed generically. The provider name comes from the request, never hard-coded, so another provider's file in the same format works unchanged.
- Given a file `data/provider3_events.json` in provider-1's format, When POST with `provider: "provider3"`, Then its events are stored under provider `provider3` and matched with the same rules.

### BE-FR-10 Provider 2 reference data loaded once at startup `[stated]` `[agreed]`
Provider 2 is the single source of truth. Its contenders (`data/provider2_contenders.csv`) and events (`data/provider2_events.csv`) are stored in their own tables and loaded **once at service startup** (idempotent upsert), not per run `[agreed]`. Pipeline runs only read them.
- Given an empty DB, When the service starts, Then `p2_contenders` has 24 rows and `p2_events` has 23 rows.
- Given the service restarts, Then the counts are unchanged (no duplicates).

### BE-FR-11 Event matching rule `[stated]` `[agreed]`
A provider event matches a P2 event when both participants resolve to the same two P2 contenders, in either home/away order, and the start times are **within 5 minutes, inclusive** `[agreed: overrides the exam's 30 minutes, user decision recorded in DECISIONS.md]`. If several P2 events qualify, the closest in time wins; an exact tie leaves the event `unmatched` `[agreed]`.
- Given P1 `p1-ev-5009` (Van Der Berg vs Silva, 16:00Z) and P2 `ev-9009` (c-122 vs c-117, 16:00), Then matched.
- Given P1 `p1-ev-5001` (18:00Z) and P2 `ev-9001` (same pair, 18:20), Then `unmatched` (20 min > 5).
- Given both participants resolved, the pair matches and |Δ| = exactly 5 min, Then matched.
- Given P1 `p1-ev-5012` (Marco Rossi, Kerr) and P2 `ev-9013` (Luca Rossi, Kerr), Then no match: contenders differ.

### BE-FR-12 No guessing: confident resolution or manual matching `[stated]` `[agreed]`
A participant name resolves to a P2 contender in this order:
1. A **resolved** manual-matching row for its normalised name (BE-FR-13).
2. Fuzzy score against every P2 contender: names are normalised (lowercase, accents stripped, `'` removed, `-` and punctuation → space, whitespace collapsed), tokens sorted, then Levenshtein similarity ratio × 100. It resolves only when **best score > 90 AND best − second-best ≥ 5** `[agreed]`. An exact normalised match scores 100.
3. Otherwise it is not guessed: a `pending` manual-matching row is created once per normalised name, storing the best candidate and its score as a suggestion.
- Given `Sean OBrien` vs P2 `Sean O'Brien`, Then resolved to `c-105` (score 100).
- Given `Pedro Gomez` vs `Pedro Gomez Ruiz` / `Pedro Gomez Santos`, Then not resolved; a pending row exists.
- Given `John Doe`, Then a pending row exists with the best (low-score) suggestion.
- Given two different P1 events containing `Pedro Gomez` in the same run, Then exactly one manual-matching row exists for it.

### BE-FR-13 Reuse manual resolutions across all providers `[stated]`
Once a name has been resolved by hand, every **future** run reuses that mapping for every provider, not only the one it came from. The lookup key is the normalised name, never the provider. Already-stored events are not reprocessed retroactively. `[agreed]`
- Given name `X` was first seen from `provider1` and later resolved by hand to P2 contender `C`, When a `provider3` file containing `X` is run, Then `X` resolves to `C` and no new manual-matching row is created.

### BE-FR-14 Persist provider events with match result `[stated]`
Each provider event is stored with its provider, its own external ID, and either the matched P2 event ID or an explicit unmatched state.
- Given a run with matched and unmatched events, When it completes, Then matched rows have `p2_event_id` set and the rest have `p2_event_id = NULL` with an explicit non-matched status.

### BE-FR-15 Run summary response `[stated]` `[agreed]`
The response summarises the run **per event**. Each event has exactly one status: `matched`, else `manual_review` (≥ 1 participant unresolved), else `unmatched` (both resolved, no P2 event in the window). `matched + manualReview + unmatched + invalid = total` `[agreed]`. It also reports `newManualNames` (manual rows created in this run).
- Given `data/provider1_events.json` on a fresh DB, Then `{ total: 14, matched: 1, manualReview: 7, unmatched: 6, invalid: 0, newManualNames: 7 }`. (Expected values from the agreed rules; verified when implemented.)

### BE-FR-16 Explicit pipeline steps with parallelism `[stated]`
The pipeline is built from named steps with declared dependencies. Independent steps run in parallel, dependent steps wait, and the dependency graph is readable in one place in code. Steps `[agreed]`:
1. In parallel: `parseProviderFile`, `loadP2Snapshot` (contenders + events from DB), `loadResolvedMappings`.
2. `resolveParticipants` (needs all of step 1).
3. `matchEvents` (needs 2).
4. `persist` (provider events + new manual rows, one transaction) (needs 3).
5. `summarize` (needs 4).
- Given a run, When the steps log their start/end, Then the three step-1 steps start before any of them ends.

### BE-FR-18 Start-time normalisation `[stated: data formats]`
All start times are compared in UTC. P2's `start_time_utc` (`YYYY-MM-DD HH:mm:ss`, no offset) is UTC by its column name. Provider start times are ISO-8601 strings with an offset (`Z` or e.g. `+03:00`) and are converted to UTC.
- Given P1 `p1-ev-5003` at `2026-10-11T21:10:00+03:00` (= 18:10Z) and P2 `ev-9003` at `2026-10-11 18:00:00`, Then the time difference is 10 min.

### BE-FR-19 Provider file format `[stated: provider1_events.json]`
A provider file is a JSON array of `{ event_id, start_time, participants: [{ id, full_name }, { id, full_name }] }`. Participants carry no home/away role, so the matching is order-insensitive by construction.
- Given an event whose `participants` array does not have exactly 2 entries, When parsed, Then it is skipped and counted as invalid (not matched). `[inferred: the rule needs two participants]`

### BE-FR-22 Manual-matching API `[agreed]`
A person lists and resolves manual-matching rows.
- Given pending rows, When `GET /manual-matches?status=pending`, Then 200 with `id`, `rawName`, `normalizedName`, `firstSeenProvider`, `suggestedContenderId`, `suggestedScore`, `status`.
- Given a pending row, When `PATCH /manual-matches/:id { "p2ContenderId": "c-111" }`, Then 200, `status = resolved`.
- Given an unknown `p2ContenderId`, Then 400 `VALIDATION_ERROR`; unknown `id`, Then 404 `NOT_FOUND`; row already resolved, Then 409 `ALREADY_RESOLVED`.

### BE-FR-17 Idempotent re-runs `[inferred: "future runs" implies the same or overlapping files are processed repeatedly]`
Re-running a file does not duplicate provider events. Rows are upserted by `(provider, external_id)` and their match result is recomputed.
- Given a file run twice, When the second run completes, Then the row count for that provider is unchanged.

## Non-functional
- Constraint: Express server `[stated]`.
- Constraint: JavaScript (Node.js, CommonJS like the PDF samples), no TypeScript `[agreed]`.
- Constraint: MySQL 8.4 in Docker Compose, accessed only via `mysql2` (one pool), SQL migrations, no ORM `[agreed]`.
- Config: `MATCH_WINDOW_MINUTES` = 5, `FUZZY_MIN_SCORE` = 90, `FUZZY_MIN_GAP` = 5 as named constants `[agreed]`.
- Testing: Jest + supertest for the middleware (single handler execution, TTL/sliding/max-age, ≤ 60 s no coalescing, LRU eviction, error path), plus the PDF's axios script as a smoke test `[agreed]`.
- Mechanism: the middleware captures the response by wrapping `res.send`/`res.json` (status, headers, body) `[agreed]`.
- Config: `CACHE_MAX_BYTES` env variable `[agreed]`.
- Constraint: server listens on port 3000; the test script calls `http://localhost:3000/test` `[stated]`.
- Constraint: in-memory cache, no external cache store `[stated]`.
- Deliverable quality: "a working core with clear trade-offs over a large, unfinished design" `[stated]`.
- Verification: code is run against the real `data/` files `[stated]`.

## Data model
MySQL 8.4, InnoDB, utf8mb4. All `DATETIME` values are UTC. Indexes beyond PK/UNIQUE/FK are decided in the init-db-mysql index phase.

### p2_contenders `[stated: CSV headers]`
| Field | Type | Nullable | Notes |
|---|---|---|---|
| contender_id | VARCHAR(32) | no | PK, e.g. `c-101` |
| first_name | VARCHAR(128) | no | |
| last_name | VARCHAR(128) | no | |
| normalized_name | VARCHAR(255) | no | `[inferred: fuzzy/exact lookup]` |

### p2_events `[stated: CSV headers]`
| Field | Type | Nullable | Notes |
|---|---|---|---|
| event_id | VARCHAR(32) | no | PK, e.g. `ev-9001` |
| start_time_utc | DATETIME | no | |
| home_contender_id | VARCHAR(32) | no | FK → p2_contenders |
| away_contender_id | VARCHAR(32) | no | FK → p2_contenders |

### provider_events `[stated]`
| Field | Type | Nullable | Notes |
|---|---|---|---|
| id | BIGINT AUTO_INCREMENT | no | PK |
| provider | VARCHAR(32) | no | |
| external_id | VARCHAR(64) | no | provider's `event_id` |
| participant1_name / participant2_name | VARCHAR(255) | no | raw `full_name` |
| participant1_contender_id / participant2_contender_id | VARCHAR(32) | yes | FK → p2_contenders, NULL if unresolved |
| start_time_utc | DATETIME | no | |
| match_status | ENUM('matched','unmatched','manual_review') | no | |
| p2_event_id | VARCHAR(32) | yes | FK → p2_events |
| updated_at | DATETIME | no | |

Constraints: UNIQUE `(provider, external_id)`; CHECK `(match_status = 'matched') = (p2_event_id IS NOT NULL)`.

### manual_matching `[stated: "a table that you design"]`
| Field | Type | Nullable | Notes |
|---|---|---|---|
| id | BIGINT AUTO_INCREMENT | no | PK |
| normalized_name | VARCHAR(255) | no | UNIQUE; provider-independent key (BE-FR-13) |
| raw_name | VARCHAR(255) | no | first seen spelling |
| first_seen_provider | VARCHAR(32) | no | audit only |
| suggested_contender_id | VARCHAR(32) | yes | FK → p2_contenders, best fuzzy candidate |
| suggested_score | DECIMAL(5,2) | yes | |
| status | ENUM('pending','resolved') | no | |
| p2_contender_id | VARCHAR(32) | yes | FK → p2_contenders, set when resolved |
| created_at / resolved_at | DATETIME | no / yes | |

Constraints: UNIQUE `normalized_name` (`COLLATE utf8mb4_bin` on this column, so the DB doesn't silently fold case/accents differently from the app's normaliser); CHECK `(status = 'resolved') = (p2_contender_id IS NOT NULL)`.

## Concurrency-sensitive operations
| Operation | Race risk | Required guarantee | Covers |
|---|---|---|---|
| Cache miss on a route with TTL > 60 s | N identical requests all miss and run the handler | exactly one handler execution; all N get the same status and body | BE-FR-5 |
| In-flight entry settles | waiters registered after resolution, or a leaked in-flight entry | in-flight entry is removed on success and failure; later requests hit the cache or rerun | BE-FR-5 |
| Storing an entry under memory pressure | eviction and insert race, size counter drift | size counter updated in the same synchronous step as the map mutation; total ≤ `CACHE_MAX_BYTES` after every insert | BE-FR-20 |
| Insert into manual_matching | two runs (or two events in one run) add the same name | one row per `normalized_name` (`INSERT ... ON DUPLICATE KEY UPDATE`) | BE-FR-12 |
| Resolve a manual row | two people resolve the same row | conditional `UPDATE ... WHERE id = ? AND status = 'pending'`; `affectedRows = 0` → 409 | BE-FR-22 |
| Upsert provider_events | two runs of the same file in parallel | no duplicate `(provider, external_id)` | BE-FR-17 |

## API contract
### GET /test
- Covers: BE-FR-7, BE-FR-1..6, BE-FR-20, BE-FR-21
- Response: `200 { "random": number }`

### POST /pipeline/run `[agreed]`
- Covers: BE-FR-8, 9, 15, 16
- Request: `{ "provider": string, "file": string }`
- Response: `200 { "runId": string, "provider": string, "file": string, "total": number, "matched": number, "unmatched": number, "manualReview": number, "invalid": number, "newManualNames": number, "durationMs": number }`
- Errors: `400 VALIDATION_ERROR`, `400 INVALID_FILE_PATH`, `404 FILE_NOT_FOUND`, `422 PARSE_ERROR`

### GET /manual-matches `[agreed]`
- Covers: BE-FR-22
- Query: `status` = `pending` | `resolved` (optional)
- Response: `200 { "items": ManualMatch[] }` (no pagination: small volume)

### PATCH /manual-matches/:id `[agreed]`
- Covers: BE-FR-13, 22
- Request: `{ "p2ContenderId": string }`
- Response: `200 ManualMatch`
- Errors: `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ALREADY_RESOLVED`

## Deliverables
- A running service with the endpoint and the database `[stated]`.
- Data files under `data/` at the repo root `[stated]`, copied from `docs/Test/`.
- `DECISIONS.md`: decisions taken, what I'd do with more time, and anything I didn't trust the AI on `[stated]`.
- Keep the AI conversation visible `[stated]`.

## Traceability
init-backend's plan references the `BE-FR-x` ids above; any id not covered by the plan must be flagged. Ids are stable: never renumber; dropped items are marked `DEPRECATED`.
