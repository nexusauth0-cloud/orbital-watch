# Phase 2 database plan

## Provider selection

The project already has a free Neon PostgreSQL integration connected to all Vercel environments. It is a managed Postgres service, supports serverless pooling through `DATABASE_URL`, and needs no additional provider or ORM. The existing Phase 1 `pg`-style data model maps naturally to relational tables, so direct parameterized SQL is sufficient and keeps the bundle small.

## Schema

| Table | Purpose |
| --- | --- |
| `schema_migrations` | Records applied schema versions. |
| `sync_runs` | One row per attempted synchronization, including counts, failures, and duration. |
| `catalogue_state` | Singleton pointer to the last successful snapshot. It is never advanced on total provider failure. |
| `orbital_objects` | Current normalized objects keyed by stable NORAD ID, with indexed filter fields and JSONB provider payloads. |
| `catalogue_changes` | New, element-updated, and disappeared-object events linked to a sync run. |
| `provider_runs` | Per-provider status and freshness for each sync run. |
| `provider_cache` | Last successful CelesTrak payload per cache key, replacing `.data/provider-cache`. |
| `sync_locks` | Atomic lease used to prevent overlapping synchronizations across instances and regions. |

Indexes cover object type, orbit class, mean altitude, element epoch, operational status, name trigram search, source arrays, change history, and provider-run lookups. NORAD ID is the primary key; catalogue changes and provider runs use generated IDs and foreign keys with cascade cleanup.

## Query strategy

- Catalogue browsing uses server-side `COUNT` plus `LIMIT/OFFSET` with allow-listed sort columns and parameterized filters.
- Dashboard and globe views request bounded summaries rather than reading the full catalogue.
- Analytics and statistics use SQL aggregates (`GROUP BY`, `CASE`, `MIN`, `MAX`) instead of loading objects into Node.
- Object detail and batch propagation fetch only the requested NORAD IDs.
- Conjunction screening is the one intentionally broad read and is capped by `CONFIG.conjunctionScreenLimit`.

## Synchronization strategy

1. Acquire a DB lease (`sync_locks`) before any provider requests. A second caller receives a 409 immediately.
2. Read a lightweight baseline of NORAD IDs, hashes, element epochs, and set numbers from the committed catalogue.
3. Fetch provider payloads through the DB-backed cache, preserving CelesTrak URL allow-listing, IPv4/TLS 1.2 pinning, retry/timeout behavior, schema validation, and stale reporting.
4. Normalize records and compare hashes to identify only changed objects.
5. In one transaction, insert a sync run, upsert changed objects, remove objects no longer present, insert bounded change events, insert provider runs, and advance `catalogue_state`.
6. If no GP records can be obtained, record a degraded run but leave `catalogue_state`, provider cache, and objects untouched. The last valid snapshot remains live.
7. Release the lease in `finally`; expiring leases are reclaimable.

## Failure behavior

Database reads return explicit error states in the UI and 503 responses from APIs. Provider failures are surfaced as `stale`/`failed` provider runs, never replaced with synthetic data. Synchronization failures return 502; lock conflicts return 409; unauthorized calls return 401.
