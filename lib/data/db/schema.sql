-- ORBITAL WATCH PostgreSQL schema, version 1.
-- Applied by scripts/migrate.mjs. All application queries are parameterized.

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id bigserial PRIMARY KEY,
  started_at timestamptz NOT NULL,
  generated_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'degraded')),
  duration_ms integer NOT NULL DEFAULT 0,
  object_count integer NOT NULL DEFAULT 0,
  published_catalogue_count integer,
  new_objects integer NOT NULL DEFAULT 0,
  updated_elements integer NOT NULL DEFAULT 0,
  failed_groups jsonb NOT NULL DEFAULT '[]'::jsonb,
  provider_runs jsonb NOT NULL DEFAULT '[]'::jsonb,
  by_type jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sync_runs_generated_at_idx ON sync_runs (generated_at DESC);

CREATE TABLE IF NOT EXISTS catalogue_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  sync_run_id bigint NOT NULL REFERENCES sync_runs(id) ON DELETE CASCADE,
  generated_at timestamptz NOT NULL,
  published_catalogue_count integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orbital_objects (
  norad_id integer PRIMARY KEY CHECK (norad_id > 0),
  name text NOT NULL,
  name_key text NOT NULL,
  international_designator text,
  object_type text NOT NULL CHECK (object_type IN ('PAYLOAD', 'ROCKET_BODY', 'DEBRIS', 'UNKNOWN')),
  source_object_type text,
  owner_name text,
  launch_date text,
  launch_site text,
  ops_status text NOT NULL,
  source_ops_status text,
  decay_date text,
  elements jsonb,
  derived jsonb,
  tle jsonb,
  sources text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL,
  element_epoch timestamptz,
  element_set_no integer,
  mean_altitude_km double precision,
  inclination double precision,
  period_minutes double precision,
  apogee_km double precision,
  perigee_km double precision,
  orbit_class text,
  has_elements boolean NOT NULL DEFAULT false,
  record_hash text NOT NULL
);

CREATE INDEX IF NOT EXISTS orbital_objects_type_idx ON orbital_objects (object_type);
CREATE INDEX IF NOT EXISTS orbital_objects_orbit_idx ON orbital_objects (orbit_class);
CREATE INDEX IF NOT EXISTS orbital_objects_altitude_idx ON orbital_objects (mean_altitude_km);
CREATE INDEX IF NOT EXISTS orbital_objects_epoch_idx ON orbital_objects (element_epoch DESC);
CREATE INDEX IF NOT EXISTS orbital_objects_has_elements_idx ON orbital_objects (has_elements, norad_id);
CREATE INDEX IF NOT EXISTS orbital_objects_owner_idx ON orbital_objects (owner_name);
CREATE INDEX IF NOT EXISTS orbital_objects_name_trgm_idx ON orbital_objects USING gin (name_key gin_trgm_ops);
CREATE INDEX IF NOT EXISTS orbital_objects_sources_idx ON orbital_objects USING gin (sources);

CREATE TABLE IF NOT EXISTS catalogue_changes (
  id bigserial PRIMARY KEY,
  sync_run_id bigint NOT NULL REFERENCES sync_runs(id) ON DELETE CASCADE,
  norad_id integer NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('new', 'elements-updated', 'decayed')),
  at timestamptz NOT NULL,
  detail text
);

CREATE INDEX IF NOT EXISTS catalogue_changes_run_idx ON catalogue_changes (sync_run_id, id);
CREATE INDEX IF NOT EXISTS catalogue_changes_at_idx ON catalogue_changes (at DESC);
CREATE INDEX IF NOT EXISTS catalogue_changes_norad_idx ON catalogue_changes (norad_id);

CREATE TABLE IF NOT EXISTS provider_runs (
  id bigserial PRIMARY KEY,
  sync_run_id bigint NOT NULL REFERENCES sync_runs(id) ON DELETE CASCADE,
  name text NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'stale', 'failed')),
  records integer NOT NULL DEFAULT 0,
  fetched_at timestamptz NOT NULL,
  provider_epoch timestamptz,
  error text,
  cached boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS provider_runs_sync_idx ON provider_runs (sync_run_id, id);

CREATE TABLE IF NOT EXISTS provider_cache (
  key text PRIMARY KEY,
  fetched_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sync_locks (
  name text PRIMARY KEY,
  owner_token text NOT NULL,
  expires_at timestamptz NOT NULL
);
