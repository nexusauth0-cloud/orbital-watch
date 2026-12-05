# Phase 2 deployment notes

## Existing resources (M2.1 audit)

- GitHub repository: `nexusauth0-cloud/orbital-watch`, default branch `main`, upstream `origin`.
- Vercel account `nexusauth0-5912`, team `nexusauth0s-projects` (`team_rlNT8gcCpgB54Y8Z1wF2ILeA`), Hobby plan.
- Vercel project `orbital-watch` (`prj_TG2n00AmrhS0WHAu1FAI1pMqIxDR`), framework `nextjs`, created without a Git production trigger for this work.
- Managed Neon PostgreSQL resource `orbital-watch-postgres` (`store_wdhrgwYCQLVUIUsy`, external ID `lucky-glitter-74721350`), free plan, connected to Production, Preview and Development.

No production deployment or custom domain was created. No existing Vercel resource was disconnected or overwritten. Phase 2.1 continues to reuse these resources.

## Environment variables and database isolation

The following names are configured in Vercel for Production, Preview and Development. Values are secrets and are never recorded here:

| Name | Source | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Neon integration | Pooled connection for application reads/writes. |
| `DATABASE_URL_UNPOOLED` | Neon integration | Direct connection for migrations. |
| `ORBITAL_WATCH_SYNC_KEY` | Generated secret | Shared key for manual/cron synchronization. |
| `CRON_SECRET` | Generated secret | Bearer secret sent automatically by Vercel Cron. |
| `PG_SCHEMA` | Plain config | PostgreSQL namespace for the target environment. |

`PG_SCHEMA` must be set per Vercel target:

| Vercel target | `PG_SCHEMA` | Database namespace |
| --- | --- | --- |
| Production | `public` | existing production catalogue |
| Preview | `preview` | isolated preview catalogue |
| Development | `development` | isolated development catalogue |
| Local browser tests | `orbital_watch_e2e` | isolated E2E fixture schema |

The application reads `PG_SCHEMA` lazily and sets `search_path` explicitly on every pooled client and migration connection. Neon's pooler ignores PostgreSQL startup `options`, so relying only on a connection-string option is not sufficient.

The database integration also provides `POSTGRES_*`, `PG*` and `NEON_PROJECT_ID` variables; the application reads only the two `DATABASE_URL*` names. `VERCEL_OIDC_TOKEN` is platform-managed and unused by this app.

Locally, use `vercel env pull .env.local --yes` after linking. `.env.local` is git-ignored. Standalone scripts load it through `scripts/load-env.mjs` without printing values.

Local `next dev` servers use a schema-specific build directory (`.next-<schema>`) when `PG_SCHEMA` is not `public`. This prevents a dev server compiled for one schema from serving a route module compiled with another schema's environment. Deployments continue to use `.next`.

## Migrations

Apply schema version 2 before the first Phase 2.1 deployment or sync:

```bash
PG_SCHEMA=preview pnpm db:migrate       # Preview-only rollout
PG_SCHEMA=development pnpm db:migrate   # Development-only rollout
```

Production remains on schema version 1 until a controlled production rollout is explicitly approved; Phase 2.1 is additive and designed to run against the existing production tables while the final migration is staged separately.

The runner uses `DATABASE_URL_UNPOOLED` (falling back to `DATABASE_URL`), pins IPv4 for Neon, verifies TLS, creates `public.pg_trgm` when needed, and records applied versions in `schema_migrations`. Version 2 adds provider-status columns, completeness/history columns and indexes; it does not delete or rewrite catalogue rows. Migration application is idempotent: an already recorded version is skipped inside a transaction, and a failed migration rolls back before the process exits.

## Provider synchronization

Phase 2.1 downloads CelesTrak's GP data as CSV. The earlier JSON `active` response could arrive truncated (`Unterminated string in JSON at position 3731784`), so JSON is no longer used. SATCAT remains CSV.

Primary GP groups downloaded on every eligible sync are `active`, `last-30-days`, `analyst`, and the four debris groups. `active` authoritatively covers `stations`, `geo`, `visual`, `science`, `weather`, `cubesat`, `starlink` and `oneweb`; those subsets are reported as `covered` rather than fetched separately. This avoids CelesTrak's duplicate-download rate limiting while preserving complete source attribution.

A CelesTrak 403 body such as `GP data has not updated since your last successful download of GROUP=active at ...` is classified as `not-modified`, not as a provider failure. Generic 403/404 responses stop immediately without retry. Requests use bounded deadlines (`requestDeadlineMs`, `satcatDeadlineMs`) and the overall sync budget is 240 seconds, leaving headroom under the Hobby function limit. Concurrency is deliberately bounded at five provider groups.

Every provider is classified as `ok`, `incomplete`, `stale`, `failed`, `covered` or `not-verified`. Sync responses and `sync_runs` record expected, attempted, successful, failed, covered, downloaded, validated, rejected and duplicate groups/records, plus the final catalogue size. A degraded sync is never reported as fully successful.

Removals and decay markings are allowed only when every source group that could have supplied an object was successfully verified, including SATCAT. On a partial or failed provider run, valid objects are preserved: no records are deleted, no decay marker is added, and the last valid snapshot remains authoritative. An older incoming element set never replaces a newer stored element.

## Scheduled synchronization

`vercel.json` registers:

```json
{ "crons": [{ "path": "/api/sync", "schedule": "0 3 * * *" }] }
```

Daily cadence satisfies the Hobby plan's 15-minute minimum spacing and CelesTrak rate limits. Both `GET /api/sync` (Vercel Cron) and `POST /api/sync` (manual/app button) are supported. Accepted credentials:

- `Authorization: Bearer $CRON_SECRET` from Vercel Cron;
- `x-orbital-watch-sync-key: $ORBITAL_WATCH_SYNC_KEY` or `Authorization: Bearer $ORBITAL_WATCH_SYNC_KEY` from operators;
- a short-lived HMAC token injected into the browser shell for the in-app Sync button (the shared key itself never reaches the client).

Responses: `200` completed (possibly `status: "degraded"`), `401` unauthorized, `409` another run holds the lease, `502` provider failure, `503` database failure. The route declares `maxDuration = 300` on Hobby. The distributed DB lease lasts 15 minutes; TTL expiry is the final recovery path. Lock release is best-effort: a pooled owner-scoped delete is followed by a direct-client retry, and a failed release never masks the sync result.

**Verification status:** the cron definition and authenticated GET handler are present in code and locally exercised. Actual scheduled execution on Vercel is not claimed until the Vercel dashboard shows a `200` invocation at 03:00 UTC.

## Operational health

`GET /api/health` is unauthenticated and returns no credentials or provider response bodies. It reports catalogue size, published count, last sync time, age/staleness, provider status counts, warnings, the active DB schema, whether a sync is running, the last run and the five most recent runs. Database errors are logged only as error metadata plus a truncated SQL statement shape; parameters, connection strings and row values are excluded.

## Performance and integrity changes

- Baseline comparison moved server-side into PostgreSQL; large baseline rows are no longer transferred to the client.
- Propagation reads use a compact object representation.
- Conjunction screening uses cached ECF/cells, forward neighbor enumeration and bounded refinement.
- Snapshot writes remain transactional with explicit rollback; an aborted sync cannot publish a half-written catalogue.
- Pooled application traffic and unpooled migrations remain separate; pool size and connection timeouts are bounded.

## Operational checks

After a Preview deployment (production was not deployed from this branch):

1. `GET /` shows `CATALOGUE ONLINE` and non-zero figures, or an explicit database banner during an outage.
2. `GET /api/health` returns `database: "reachable"`, `schema: "preview"`, `status: "ok"` or an explained `degraded` state, and non-empty recent runs.
3. `GET /api/stats` returns `hasSnapshot: true` and current provider runs.
4. `GET /api/catalog?limit=5` returns paginated records from the preview schema.
5. `/globe`, `/tracker`, `/catalogue`, `/analytics`, `/conjunctions`, `/events` and `/settings` render with the scientific warnings intact.
6. `POST /api/sync` and `GET /api/sync` without credentials return `401`; with credentials they return a JSON summary. Do not invoke a live provider sync against a target unless its provider-cache budget has been approved.
7. The Vercel Cron invocation in the dashboard shows a `200` response at 03:00 UTC before scheduled execution is claimed.

Before a production rollout, apply migration v2 to `public` under an approved change window, verify the additive columns with `SELECT version FROM schema_migrations`, and confirm the production catalogue digest before/after. No production reset, destructive migration or `main` merge was performed while preparing this branch.

## Security review summary

- All data SQL is parameterized; dynamic identifiers come from allow-lists only.
- Provider requests are restricted to fixed CelesTrak paths/hosts; redirects are revalidated.
- Secrets are server-only and stored as Vercel Secrets / ignored env files.
- Database reads degrade to explicit UI/API errors; no mock or cached-in-memory statistics are substituted.
- Synchronization is authenticated and protected by an atomic, expiring DB lease.
- Database error logging cannot emit secrets, parameters or row values.
- Preview and E2E run in separate schemas; no synthetic records are written to production.
- No `LICENSE` or billing change was introduced; the Neon resource remained on the verified free plan.
