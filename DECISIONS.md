# Decisions

## Part 1: caching middleware

- **JavaScript (CommonJS) over TypeScript.** The exam samples are JavaScript and the spec asks for it. Types are documented with JSDoc.
- **Central config map with exact-path lookup.** One global middleware reads `"METHOD /path"` entries from `cache.config.js`. Simple and visible in one place, but parameterized routes (`/items/:id`) are not supported; a per-route middleware factory would be needed for those.
- **Sliding TTL plus an absolute `maxAgeMs` cap (default 3 x TTL).** A hot entry would otherwise never expire and could serve stale data forever.
- **Hand-written `Map` LRU bounded by `CACHE_MAX_BYTES` instead of `lru-cache`.** A `Map` keeps insertion order, so moving an entry to the end on hit gives LRU in a few lines, and the byte-size accounting is explicit and testable. A library is the better choice if more eviction policies are needed.
- **Coalescing strictly above 60 000 ms.** Exactly 60 000 ms does not coalesce, as the exam says "more than 1 minute". The lookup in the store, the lookup in the in-flight map and the registration of the leader happen in the same synchronous tick, so two requests can never both become leader.
- **Errors are shared, never cached.** Followers receive the same status and body as the leader, even for 4xx/5xx, but only 2xx responses are stored and the in-flight entry is always removed.
- **If the leader's connection closes before a response, followers run the handler themselves** instead of all failing.
- **Lazy expiry, no sweep timer.** Expired entries are dropped when read or evicted by size pressure. No background timers to manage or leak; the cost is that expired entries can occupy memory until touched or evicted.
- **Per-process cache.** Each container or process has its own cache; there is no sharing across instances, which matches the "in-memory" requirement.
- **Part 1 has no database of its own.** The cache is in memory; Part 2 added MySQL for the pipeline and `/health` now also checks it.

## Part 2: event-matching pipeline

- **5-minute match window (user override of the exam's 30).** `MATCH_WINDOW_MINUTES = 5`, inclusive. Expected impact on `provider1_events.json`: 1 matched, 7 manual review, 6 unmatched (the 20 and 30 minute offsets no longer match).
- **Provider 2 is loaded once at startup.** Contenders and events are upserted from the CSVs by primary key, so restarts are idempotent. Pipeline runs only read them; changing the CSVs needs a restart.
- **Fuzzy rule: best score above 90 and at least 5 points ahead of the second best.** Names are normalized (accents stripped, lowercase, apostrophes removed, other punctuation to space), tokens sorted, then compared with a Levenshtein ratio. The gap rule keeps `Pedro Gomez` (two similar contenders) and duplicated contender names out of automatic matching. Non-Latin letters are dropped by the normalizer, so such names end up in manual review or are rejected as invalid when nothing is left.
- **No blocking key.** Every distinct name is scored against all contenders in application code. Fine for 24 contenders; with a large authority table a blocking key (see the matching reference) would be needed.
- **Per-event summary.** Each event has exactly one status (`matched`, else `manual_review`, else `unmatched`), so `matched + manualReview + unmatched + invalid = total`. An event whose file `event_id` repeats counts once (the last row wins, with a warning).
- **Invalid rows are logged and counted, not stored.** No rejects table: the row index and reason go to the log, the count to the summary and `pipeline_runs`.
- **Synchronous run inside the request.** Files are small and the exam asks for the summary in the response. Large files would need a job and a 202.
- **Whole-file reads.** Provider JSON and P2 CSVs are read into memory (`csv-parse/sync`); streaming parsers would be needed for large files.
- **Resolutions apply to future runs only.** Events already stored as `manual_review` are not reprocessed when a person resolves a name; re-running the file does that. The lookup key is the normalized name, never the provider.
- **One transaction per run for persistence.** The overlay suggests one transaction per chunk; here manual names and provider events are written atomically in one transaction (chunked by `INGEST_BATCH_SIZE`), because a run should be all-or-nothing and files are small. Rows are written in sorted key order to reduce deadlocks, and `withTransaction` retries deadlocks and lock waits 3 times.
- **Idempotency by unique keys.** `UNIQUE (provider, external_id)` with `INSERT ... ON DUPLICATE KEY UPDATE`, and `UNIQUE (normalized_name)` with `ON DUPLICATE KEY UPDATE id = id` (the pool uses `-FOUND_ROWS`, so `affectedRows` counts only really inserted names). Resolving a manual row is a conditional `UPDATE ... WHERE status = 'pending'`, so one of two parallel callers gets 409.
- **MySQL via `mysql2`, no ORM.** One pool, parameterized SQL only, numbered SQL migrations with a checksum and an advisory lock. The only index beyond keys is `idx_p2_events_start_time` (the P2 time-range query); `npm run db:explain` shows the plans on ~200k seeded rows.
- **`allowPublicKeyRetrieval: true`.** MySQL 8.4 authenticates with `caching_sha2_password`; without TLS the client must fetch the server's RSA key. It is enabled because the connection stays inside the Docker network or localhost; use TLS for a remote database.
- **Test database as root.** `TEST_DATABASE_URL` uses the root user so the test setup can create and truncate its own database; it never points at the application database.

## What I'd do with more time

- Support parameterized routes (match on the route pattern, not the exact path) and `Cache-Control`/`Vary` awareness.
- Expose cache metrics (hits, misses, coalesced requests, evictions).
- Optional background sweep for expired entries when the cache is large and mostly cold.
- A shared cache (for example Redis) if the service runs as multiple instances.
- Pipeline: run large files as background jobs with a 202 and status endpoint, stream files, add a blocking key and phonetic matching, reprocess stored `manual_review` events when a name is resolved, and refresh Provider 2 data without a restart.

## Where I didn't trust the AI

1. I decided that invalid records should be logged and excluded from persistence, although I was needed that 
2. cache memory management -  i identified the risk of uncontrolled memory growth and introduced a configurable memory limit through an environment variable, combined with an LRU eviction strategy
3. I introduced fuzzy matching with a confidence threshold above 90%, combined with an additional safeguard against ambiguous matches.
4.  I identified the risk of uncontrolled memory growth and introduced a configurable memory limit through an environment variable, combined with an LRU eviction strategy.
5. this projected structued by me, with my preprepared skill include and what library to use
6. I defined the project structure using my own predefined AI skills, which specify the architecture, coding standards, design patterns (such as the Singleton pattern), technologies, and libraries to be used. The AI followed my development guidelines rather than making these decisions independently.
