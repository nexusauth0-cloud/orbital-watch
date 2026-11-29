# M2.1 infrastructure and deployment audit

Date: 2026-11-29

This audit records only resources that were discovered or explicitly created for ORBITAL WATCH. No secret values are included.

## Existing resources

| Area | Finding |
| --- | --- |
| Git host | Public GitHub repository `nexusauth0-cloud/orbital-watch`, default branch `main`. |
| Phase 1 baseline | Root commit `f8cfaae063ed30ddccb83fe6034307f765d6a06c`; local and remote `main` matched before Phase 2 started. |
| Vercel account | Account `nexusauth0-5912`; team `nexusauth0's projects` (`nexusauth0s-projects`, `team_rlNT8gcCpgB54Y8Z1wF2ILeA`); Hobby plan. |
| Vercel project at audit time | No `orbital-watch` project existed. No project domains, deployments, or installed storage integrations were found. |
| Storage at audit time | No Neon/Postgres resource was connected to the project. |
| Provider | CelesTrak GP and SATCAT endpoints were live-verified during Phase 1. |

## Resources created for Phase 2

| Resource | Details |
| --- | --- |
| Vercel project | `orbital-watch`, project ID `prj_TG2n00AmrhS0WHAu1FAI1pMqIxDR`, framework `nextjs`, Node.js `26.x`. Created without a production Git trigger and then linked locally. |
| Deployment protection | Vercel Authentication for all non-custom-domain requests. Password and trusted-IP protection are disabled. No production deployment has been made. |
| Neon PostgreSQL | `orbital-watch-postgres`, resource ID `store_wdhrgwYCQLVUIUsy`, external ID `lucky-glitter-74721350`, status `ready`, free plan `free_v3`, connected to production, preview, and development. |
| Connection strings | `DATABASE_URL` (pooled application access) and `DATABASE_URL_UNPOOLED` (migrations). Names were discovered through the integration; values are only in ignored local/Vercel environment storage. |
| Synchronization secret | `ORBITAL_WATCH_SYNC_KEY` is the app's existing key convention. It is configured as a Vercel Secret and in ignored local environment storage. `CRON_SECRET` is accepted only when it exactly matches the app key, so Vercel Cron can use either name. |

## Cron support

Vercel Cron is available on the Hobby plan. Scheduled jobs must be at least 15 minutes apart on Hobby, so synchronization is configured as a single daily run. The `/api/sync` route keeps the existing manual POST path and remains secret-gated.

## Decisions

1. Use the already-provisioned free Neon PostgreSQL integration. Do not add a second database provider or an ORM.
2. Use `pg` directly with a small pooled client for app traffic and an unpooled client for schema migration.
3. Store provider cache payloads in PostgreSQL so serverless instances have no dependency on the local `.data/` directory.
4. Use a database lease row for cross-instance synchronization exclusion, with the existing in-process flag retained only as a fast local response signal.
5. Keep all pages and APIs dynamic and database-backed. Empty, loading, and error states remain explicit; no mock records or fabricated statistics are used.
6. Do not deploy to production, merge into `main`, or take any paid infrastructure action without explicit approval.

## Out of scope

Production promotion, custom domains, paid Neon plans, database dumps, committed `.env` files, committed `.data/` snapshots, and force-push/history rewriting are all excluded from this phase.
