# ORBITAL WATCH

**Monitoring Earth's orbital environment.**

A research-grade orbital intelligence workspace built on public CelesTrak GP/OMM and SATCAT data. It visualizes catalogued objects with SGP4 propagation, provides a searchable catalogue, orbital analytics and clearly-labelled preliminary proximity screening.

> **Scientific scope:** Public catalogues are incomplete, especially for small debris. Propagated positions are estimates from mean orbital elements, not sensor observations. No collision probabilities are computed.

## Phase 0 — repository audit

The original workspace root was a home directory containing unrelated projects and no orbital application. The root itself was not a Git repository and had no branch or working tree. No existing orbital code, routes, components or configuration were present to preserve. This project was therefore created as a **new** Next.js application; no existing repository was modified or deleted.

Provider behaviour was verified before integration:

- `https://celestrak.org/NORAD/elements/gp.php?GROUP=<group>&FORMAT=json` returns OMM-like JSON with mean elements. A `FORMAT=csv` variant is also available.
- Valid groups include `active`, `stations`, `last-30-days`, `geo`, `visual`, `science`, `weather`, `cubesat`, `analyst`, `starlink`, `oneweb`, `iridium-33-debris`, `cosmos-2251-debris`, `fengyun-1c-debris`, `cosmos-1408-debris`. There is **no** generic `debris`, `payloads` or `all` group.
- `https://celestrak.org/pub/satcat.csv` returns the published catalogue records with `OBJECT_TYPE`, `OPS_STATUS_CODE`, owner, launch data and decay dates.
- CelesTrak rate-limits repeated downloads of unchanged GP data with HTTP 403; caching and a 24-hour default refresh interval are mandatory.
- CelesTrak's TLS endpoint requires TLS 1.2 and IPv4 with Node's `https` client. The provider client pins both.

## Architecture

```text
CelesTrak GP groups ─┐
                      ├─> provider client (allow-listed URLs, retry, TLS 1.2)
CelesTrak SATCAT ────┘        │
                               ▼
                     validation + normalization
                               │  (zod schemas, dedupe by NORAD ID,
                               ▼   SATCAT classification, no fabricated values)
                     MANAGED POSTGRESQL (Neon / pooled connection)
                        │            │              │
                        ▼            ▼              ▼
                    statistics   analytics      API routes
                        (SQL aggregates + bounded, indexed queries)
                                                    │
                                                    ▼
                                  SGP4 propagation service (satellite.js)
                                  TEME → ECEF (GMST) → scene coordinates
                                                    │
                                                    ▼
                                     React + WebGL globe (instanced markers)
```

Persistence, repositories, synchronization and read services are separate layers. Provider responses (including SATCAT) are cached in PostgreSQL, and a database lease prevents overlapping synchronizations across instances and regions. Orbital propagation is never performed in React components.

### Key files

| Path | Responsibility |
| --- | --- |
| `lib/providers/celestrak-client.ts` | Allow-listed HTTPS client, DB-backed response cache, SATCAT CSV parser |
| `lib/providers/schema.ts` | zod validation of GP/OMM records |
| `lib/data/normalize.ts` | Classification, epoch normalization, deduplication by NORAD ID |
| `lib/data/db/pool.ts` | Bounded serverless-safe connection pool with search-path isolation |
| `lib/data/db/schema.sql` | Versioned relational schema, constraints and indexes |
| `lib/data/repositories/` | Repository contracts and parameterized PostgreSQL implementations |
| `lib/data/sync.ts` | Transactional synchronization, provider run log, hash-based change detection |
| `lib/data/sync-lock.ts` | Distributed DB lease with a fast in-process conflict signal |
| `lib/data/app-data.ts` | Page/API read services with explicit empty, loading and error states |
| `lib/env.ts`, `lib/config.ts` | Validated server environment and bounded operational limits |
| `lib/orbital/elements.ts` | Documented orbit boundaries and two-body estimates |
| `lib/orbital/propagate.ts` | OMM → SGP4 state, TEME → ECEF, trajectory sampling |
| `lib/data/conjunctions.ts` | Preliminary geometric proximity screening |
| `lib/visualization/geo.ts` | ECEF → three.js scene axis mapping |
| `app/api/*` | Validated JSON endpoints for catalogue, stats, positions, screening and sync |
| `components/globe/*` | WebGL globe with instanced markers, grid and trajectory line |
| `scripts/migrate.mjs` | Idempotent schema migration runner (uses `DATABASE_URL_UNPOOLED`) |
| `tests/e2e/` | Playwright browser coverage against an isolated PostgreSQL schema |

Database tables:

| Table | Purpose |
| --- | --- |
| `schema_migrations` | Applied schema versions. |
| `sync_runs` / `catalogue_state` | Every attempted synchronization and a pointer to the last valid snapshot. |
| `orbital_objects` | Current normalized objects keyed by stable NORAD ID. |
| `catalogue_changes` | New, element-updated and disappeared-object events. |
| `provider_runs` | Per-provider status and freshness for a sync run. |
| `provider_cache` | Last successful provider payload, replacing `.data/provider-cache`. |
| `sync_locks` | Atomic lease preventing overlapping synchronizations. |

See [`docs/phase-2/database-plan.md`](docs/phase-2/database-plan.md) for indexes, query strategy and failure behavior.

### Routes

- `/` — overview command center with live data figures and globe
- `/tracker` — interactive tracker with class/altitude filters, time control and selection
- `/catalogue` and `/catalogue/[id]` — searchable catalogue and object record
- `/analytics` — population charts computed from the synchronized catalogue
- `/conjunctions` — preliminary proximity screening with explicit limitations
- `/events` — catalogue differences and synchronization checkpoints
- `/settings` — provider run log, classification boundaries and attribution

### API

- `GET /api/stats` — catalogue statistics, provider status, recent changes, history
- `GET /api/catalog?...` — validated server-side search/filter/sort/pagination
- `GET /api/catalog/[id]?trajectory=1` — object record with sampled ECEF trajectory
- `POST /api/positions` — batch SGP4 propagation (`ids`, optional `time`, max 600)
- `GET /api/conjunctions?threshold=50&time=...` — geometric screening
- `POST /api/sync` — authenticated provider synchronization

All provider URLs are built from a fixed allow-listed origin; user input cannot select a URL. API parameters are validated with zod. Secrets are never sent to the browser: the in-app Sync button uses a short-lived HMAC token signed by `ORBITAL_WATCH_SYNC_KEY`, while Vercel Cron and external callers use the shared key directly.

## Environment variables

Copy `.env.example` to `.env.local` and fill in values from your own Neon/Vercel integration. **Never commit `.env*` files or secret values.**

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Pooled PostgreSQL connection used by all application reads and writes. |
| `DATABASE_URL_UNPOOLED` | migration only | Direct connection used by `pnpm db:migrate`. |
| `ORBITAL_WATCH_SYNC_KEY` | yes for sync | Shared key for `POST /api/sync`, accepted as `x-orbital-watch-sync-key` or `Bearer`. |
| `CRON_SECRET` | yes for Vercel Cron | Vercel Cron's automatic bearer secret; use a distinct or identical value as desired. |
| `PG_SCHEMA` | no | Schema for application queries and fixtures (default `public`). E2E uses `orbital_watch_e2e`. |
| `ORBITAL_WATCH_REFRESH_HOURS` | no | Minimum provider cache lifetime in hours (default `24`, range 1–720). |
| `ORBITAL_WATCH_TEST_DB_FAILURE` | no | Development-only error-state simulation for browser tests. |

Generate a sync secret with `openssl rand -hex 32`. On Vercel, store these as encrypted environment variables for Production, Preview and Development. The connected Neon integration supplies the database values; do not paste them into source control.

## Running locally

```bash
pnpm install
cp .env.example .env.local   # then fill in your own values
pnpm db:migrate              # applies the schema once to your database
pnpm dev
# Open http://localhost:3000, then click "Synchronize catalogue" once.
```

The first synchronization establishes the change-detection baseline; later runs record new, updated and disappeared objects. When no GP records can be obtained, a degraded run is recorded and the last valid catalogue snapshot remains live.

Verification:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e:install   # first time only
pnpm test:e2e           # isolated fixtures + DB-error browser suite
```

Browser tests run against `PG_SCHEMA=orbital_watch_e2e`, truncating only that schema and inserting deterministic fixtures. Never point E2E at a schema containing data you want to keep.

## Deployment on Vercel

The project is linked to the existing Vercel project and has a connected free Neon PostgreSQL integration. `vercel.json` schedules `POST /api/sync` daily at 03:00 UTC; Vercel Cron authenticates with `CRON_SECRET`, and the route also accepts `ORBITAL_WATCH_SYNC_KEY`. Apply migrations before the first deployment:

```bash
vercel link --scope <your-scope> --project <your-project>
vercel env pull .env.local --yes
pnpm db:migrate
```

Detailed deployment notes, including environment scope and operational checks, are in [`docs/phase-2/deployment.md`](docs/phase-2/deployment.md). This branch does **not** trigger a production deployment or merge into `main`.

## Data interpretation

- **Catalogued objects** = objects with GP elements in the configured CelesTrak groups.
- **Published SATCAT count** = undecayed records in the full SATCAT CSV; most lack public GP elements.
- **Debris / payload / rocket body** = SATCAT `OBJECT_TYPE`; debris-specific GP groups provide the debris label when SATCAT metadata is absent.
- **Operational** = SATCAT `OPS_STATUS_CODE = +` only.
- **Altitude / apogee / perigee / velocity** = two-body estimates from mean motion and eccentricity.
- **Orbit classes:** LEO apogee < 2,000 km; MEO perigee ≥ 2,000 km and apogee < 35,000 km; GEO perigee ≥ 34,700 km, inclination < 5°, eccentricity < 0.01; HEO for remaining high-apogee or crossing orbits.
- **Conjunctions:** spatial screening of propagated positions with a short refinement window. Pairs within the threshold that share an element set or have relative speed below 10 m/s are counted as co-located/low-relative-motion pairs and excluded, since they typically represent attached or formation-flying catalogue entries. No covariance, risk score or probability of collision is produced.

Provider failures are displayed explicitly. If a cached payload must be used after a failed fetch, it is marked `stale`; no mock or synthetic records are ever substituted. Database outages produce a banner in the UI and `503` responses from APIs rather than fabricated statistics.

## Attribution

- Orbital elements and SATCAT metadata: CelesTrak, derived from USSF space surveillance data.
- Earth imagery: NASA Visible Earth, distributed with the `three-globe` example assets. See [`ASSET_NOTICES.md`](ASSET_NOTICES.md) for source, checksum and usage terms.
- Propagation: `satellite.js` (SGP4/SDP4).

## Status

Implemented: application shell/design system, real provider ingestion with PostgreSQL caching and change tracking, transactional synchronization with a distributed lease, Vercel Cron authentication, all browser routes and APIs backed by managed PostgreSQL, browser E2E coverage and a production build.

Remaining limitations:

1. Public GP groups do not cover the entire catalogue; debris coverage is limited to published special-interest groups.
2. No authenticated Space-Track provider, covariance data, validated conjunction assessment or observation history is available.
3. The tracker renders a bounded subset (up to 4,000 markers) to keep WebGL and propagation costs predictable.
4. Earth imagery is a static texture, not a live weather or illumination layer.
5. Production deployment, domain configuration and merging into `main` remain deliberately out of scope for this change set.
