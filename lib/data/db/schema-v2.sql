-- ORBITAL WATCH PostgreSQL schema, version 2.
-- Additive migration: records synchronization completeness and per-provider
-- diagnostics without rewriting or deleting existing catalogue data.

ALTER TABLE sync_runs
  ADD COLUMN IF NOT EXISTS degraded_groups jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE sync_runs
  ADD COLUMN IF NOT EXISTS completeness jsonb;

ALTER TABLE provider_runs
  DROP CONSTRAINT IF EXISTS provider_runs_status_check;

ALTER TABLE provider_runs
  ADD CONSTRAINT provider_runs_status_check
  CHECK (status IN ('ok', 'stale', 'failed', 'incomplete', 'not-verified'));

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS failure_kind text NOT NULL DEFAULT 'none';

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS http_status integer;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS downloaded integer NOT NULL DEFAULT 0;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS validated integer NOT NULL DEFAULT 0;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS rejected integer NOT NULL DEFAULT 0;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS duplicates integer NOT NULL DEFAULT 0;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS expected integer;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS cache_age_ms bigint;

ALTER TABLE provider_runs
  ADD COLUMN IF NOT EXISTS note text;

CREATE INDEX IF NOT EXISTS sync_runs_status_generated_idx
  ON sync_runs (status, generated_at DESC);
