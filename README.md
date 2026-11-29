# ORBITAL WATCH

**Monitoring Earth's orbital environment.**

A research-grade orbital intelligence workspace built on public CelesTrak GP/OMM and SATCAT data. It visualizes catalogued objects with SGP4 propagation, provides a searchable catalogue, orbital analytics and clearly-labelled preliminary proximity screening.

> **Scientific scope:** Public catalogues are incomplete, especially for small debris. Propagated positions are estimates from mean orbital elements, not sensor observations. No collision probabilities are computed.

## Phase 0 — repository audit

The original workspace root was a home directory containing unrelated projects and no orbital application. The root itself was not a Git repository and had no branch or working tree. No existing orbital code, routes, components or configuration were present to preserve. This project was therefore created as a **new** Next.js application; no existing repository was modified or deleted.

Provider behaviour was verified before integration:

- `https://celestrak.org/NORAD/elements/gp.php?GROUP=<group>&FORMAT=json` returns OMM-like JSON with mean elements. A `FORMAT=csv` variant is also available.
- Valid groups include `active`, `stations`, `last-30-days`, `geo`, `visual`, `science`, `weather`, `cubesat`, `analyst`, `starlink`, `oneweb`, `iridium-33-debris`, `cosmos-2251-debris`, `fengyun-1c-debris`, `cosmos-1408-debris`. There is **no** generic `debris`, `payloads` or `all` group.
- `https://celestrak.org/pub/satcat.csv` returns ~71,000 catalogue records with `OBJECT_TYPE`, `OPS_STATUS_CODE`, owner, launch data and decay dates.
- CelesTrak rate-limits repeated downloads of unchanged GP data with HTTP 403; caching and a 24-hour default refresh interval are mandatory.
- CelesTrak's TLS endpoint requires TLS 1.2 and IPv4 with Node's `https` client. The provider client pins both.

## Architecture

```text
CelesTrak GP groups ─┐
                     ├─> provider client (allow-listed URLs, cache, retry, TLS 1.2)
CelesTrak SATCAT ────┘        │
                              ▼
                    validation + normalization
                              │  (zod schemas, dedupe by NORAD ID,
                              ▼   SATCAT classification, no fabricated values)
                    CATALOGUE SNAPSHOT (.data/catalogue.json)
                       │            │              │
                       ▼            ▼              ▼
                   statistics   analytics      API routes
                                                   │
                                                   ▼
                                 SGP4 propagation service (satellite.js)
                                 TEME → ECEF (GMST) → scene coordinates
                                                   │
                                                   ▼
                                    React + WebGL globe (instanced markers)
```

Layers are kept separate: providers, ingestion/caching, normalization, orbital calculations, application services, API endpoints and visualization. Orbital propagation is never performed in React components.

### Key files

| Path | Responsibility |
| --- | --- |
| `lib/providers/celestrak-client.ts` | Allow-listed HTTPS client, raw response cache, SATCAT CSV parser |
| `lib/providers/schema.ts` | zod validation of GP/OMM records |
| `lib/data/normalize.ts` | Classification, epoch normalization, deduplication by NORAD ID |
| `lib/data/sync.ts` | Controlled synchronization, provider run log, change detection |
| `lib/data/store.ts` | Atomic snapshot/history persistence and in-process sync lock |
| `lib/orbital/elements.ts` | Documented orbit boundaries and two-body estimates |
| `lib/orbital/propagate.ts` | OMM → SGP4 state, TEME → ECEF, trajectory sampling |
| `lib/data/conjunctions.ts` | Preliminary geometric proximity screening |
| `lib/visualization/geo.ts` | ECEF → three.js scene axis mapping |
| `app/api/*` | Validated JSON endpoints for catalogue, stats, positions, screening and sync |
| `components/globe/*` | WebGL globe with instanced markers, grid and trajectory line |

### Routes

- `/` — overview command center with live data figures and globe
- `/tracker` — interactive tracker with class/altitude filters, time control and selection
- `/catalogue` and `/catalogue/[id]` — searchable catalogue and object record
- `/analytics` — population charts computed from the synchronized snapshot
- `/conjunctions` — preliminary proximity screening with explicit limitations
- `/events` — catalogue differences and synchronization checkpoints
- `/settings` — provider run log, classification boundaries and attribution

### API

- `GET /api/stats` — catalogue statistics, provider status, recent changes, history
- `GET /api/catalog?...` — validated search/filter/sort/pagination
- `GET /api/catalog/[id]?trajectory=1` — object record with sampled ECEF trajectory
- `POST /api/positions` — batch SGP4 propagation (`ids`, optional `time`, max 600)
- `GET /api/conjunctions?threshold=50&time=...` — geometric screening
- `POST /api/sync` — controlled provider synchronization

All provider URLs are built from a fixed allow-listed origin; user input cannot select a URL. API parameters are validated with zod. Secrets are never sent to the browser. `ORBITAL_WATCH_SYNC_KEY`, if set, is required as `x-orbital-watch-sync-key` on sync requests.

## Running locally

```bash
pnpm install
pnpm dev
# Open http://localhost:3000, then click "Synchronize catalogue" once.
```

Environment variables (all optional):

| Variable | Purpose |
| --- | --- |
| `ORBITAL_WATCH_REFRESH_HOURS` | Minimum cache lifetime for provider payloads (default `24`) |
| `ORBITAL_WATCH_SYNC_KEY` | Shared key required to trigger synchronization |

Synchronized data is stored in `.data/` (git-ignored). **Deployment note:** this file-based store requires a writable persistent volume. On ephemeral/serverless filesystems, replace `lib/data/store.ts` with a database-backed store (e.g., Neon Postgres) and run synchronization from a scheduled job rather than an on-demand request.

Verification:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Data interpretation

- **Catalogued objects** = objects with GP elements in the configured CelesTrak groups.
- **Published SATCAT count** = undecayed records in the full SATCAT CSV; most lack public GP elements.
- **Debris / payload / rocket body** = SATCAT `OBJECT_TYPE`; debris-specific GP groups provide the debris label when SATCAT metadata is absent.
- **Operational** = SATCAT `OPS_STATUS_CODE = +` only.
- **Altitude / apogee / perigee / velocity** = two-body estimates from mean motion and eccentricity.
- **Orbit classes:** LEO apogee < 2,000 km; MEO perigee ≥ 2,000 km and apogee < 35,000 km; GEO perigee ≥ 34,700 km, inclination < 5°, eccentricity < 0.01; HEO for remaining high-apogee or crossing orbits.
- **Conjunctions:** spatial screening of propagated positions with a short refinement window. Pairs within the threshold that share an element set or have relative speed below 10 m/s are counted as co-located/low-relative-motion pairs and excluded, since they typically represent attached or formation-flying catalogue entries. No covariance, risk score or probability of collision is produced.

Provider failures are displayed explicitly. If a cached payload must be used after a failed fetch, it is marked `stale`; no mock or synthetic records are ever substituted.

## Attribution

- Orbital elements and SATCAT metadata: CelesTrak, derived from USSF space surveillance data.
- Earth imagery: NASA Visible Earth, distributed with the `three-globe` example assets. See [`ASSET_NOTICES.md`](ASSET_NOTICES.md) for source, checksum and usage terms.
- Propagation: `satellite.js` (SGP4/SDP4).

## Status and remaining work

Implemented in the Phase 1 milestone: application shell/design system, real provider ingestion with caching and change tracking, overview, WebGL tracker, catalogue and object detail, analytics, preliminary conjunction screening, events, settings, tests and production build.

Known limitations:

1. Public GP groups do not cover the entire catalogue; debris coverage is limited to published special-interest groups.
2. File-based persistence is single-instance and unsuitable for ephemeral serverless deployments.
3. No authenticated Space-Track provider, covariance data, validated conjunction assessment or observation history is available.
4. The tracker renders a bounded subset (up to 4,000 markers) to keep WebGL and propagation costs predictable.
5. Earth imagery is a static texture, not a live weather or illumination layer.
