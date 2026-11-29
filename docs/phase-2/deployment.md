# Phase 2 deployment notes

## Existing resources (M2.1 audit)

- GitHub repository: `nexusauth0-cloud/orbital-watch`, default branch `main`, upstream `origin`.
- Vercel account `nexusauth0-5912`, team `nexusauth0s-projects` (`team_rlNT8gcCpgB54Y8Z1wF2ILeA`), Hobby plan.
- Vercel project `orbital-watch` (`prj_TG2n00AmrhS0WHAu1FAI1pMqIxDR`), framework `nextjs`, created without a Git production trigger for this work.
- Managed Neon PostgreSQL resource `orbital-watch-postgres` (`store_wdhrgwYCQLVUIUsy`, external ID `lucky-glitter-74721350`), free plan, connected to Production, Preview and Development.

No production deployment or custom domain was created. No existing Vercel resource was disconnected or overwritten.

## Environment variables

The following names are configured in Vercel for Production, Preview and Development. Values are secrets and are never recorded here:

| Name | Source | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Neon integration | Pooled connection for application reads/writes. |
| `DATABASE_URL_UNPOOLED` | Neon integration | Direct connection for migrations. |
| `ORBITAL_WATCH_SYNC_KEY` | Generated secret | Shared key for manual/cron synchronization. |
| `CRON_SECRET` | Generated secret | Bearer secret sent automatically by Vercel Cron. |

The database integration also provides `POSTGRES_*`, `PG*` and `NEON_PROJECT_ID` variables; the application reads only the two `DATABASE_URL*` names. `VERCEL_OIDC_TOKEN` is platform-managed and unused by this app.

Locally, use `vercel env pull .env.local --yes` after linking. `.env.local` is git-ignored. Standalone scripts load it through `scripts/load-env.mjs` without printing values.

## Migrations

Apply schema version 1 before the first deployment or sync:

```bash
pnpm db:migrate
```

The runner uses `DATABASE_URL_UNPOOLED` (falling back to `DATABASE_URL`), pins IPv4 for Neon, verifies TLS, creates `public.pg_trgm`, and records applied versions in `schema_migrations`. Setting `PG_SCHEMA` applies the same schema to an isolated namespace for browser tests.

Neon's pooler ignores PostgreSQL startup `options`, so the application sets `search_path` explicitly on each pooled client in `lib/data/db/pool.ts`. This keeps `PG_SCHEMA` effective in serverless functions.

## Scheduled synchronization

`vercel.json` registers:

```json
{ "crons": [{ "path": "/api/sync", "schedule": "0 3 * * *" }] }
```

Daily cadence is required by the Hobby plan's 15-minute minimum spacing and by CelesTrak rate limits. `POST /api/sync` accepts:

- `Authorization: Bearer $CRON_SECRET` from Vercel Cron;
- `x-orbital-watch-sync-key: $ORBITAL_WATCH_SYNC_KEY` or `Authorization: Bearer $ORBITAL_WATCH_SYNC_KEY` from operators;
- a short-lived HMAC token injected into the browser shell for the in-app Sync button (the shared key itself never reaches the client).

Responses: `200` completed (possibly `status: "degraded"`), `401` unauthorized, `409` another run holds the lease, `502` provider failure, `503` database failure. Logs contain no secrets. The route declares `maxDuration = 300`; the DB lease lasts 15 minutes so an expired function cannot leave a permanent lock.

## Operational checks

After a deployment (not performed on this branch):

1. `GET /` shows `CATALOGUE ONLINE` and non-zero figures, or an explicit database banner during an outage.
2. `GET /api/stats` returns `hasSnapshot: true` and current provider runs.
3. `POST /api/sync` without credentials returns `401`; with credentials it returns a JSON summary.
4. `GET /api/catalog?limit=5` returns paginated records from PostgreSQL.
5. The Cron invocation in the Vercel dashboard shows a `200` response at 03:00 UTC.

## Security review summary

- All data SQL is parameterized; dynamic identifiers come from allow-lists only.
- Provider requests are restricted to fixed CelesTrak paths/hosts; redirects are revalidated.
- Secrets are server-only and stored as Vercel Secrets / ignored env files.
- Database reads degrade to explicit UI/API errors; no mock or cached-in-memory statistics are substituted.
- Synchronization is authenticated and protected by an atomic, expiring DB lease.
- No `LICENSE` or billing change was introduced; the Neon resource remained on the verified free plan.
