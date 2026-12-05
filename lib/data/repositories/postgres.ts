import { randomUUID } from "node:crypto";
import { Client, type QueryResultRow } from "pg";
import { CONFIG } from "@/lib/config";
import { connectionConfig } from "@/lib/data/db/connection";
import { query, queryOne, withTransaction, type TransactionClient } from "@/lib/data/db/pool";
import { hashOrbitalObject } from "@/lib/data/hash";
import { readServerEnv } from "@/lib/env";
import type {
  CatalogChange,
  CatalogStats,
  DerivedOrbit,
  OrbitalElements,
  OrbitalObject,
  ProviderFailureKind,
  ProviderRun,
  SyncCompleteness,
} from "@/lib/types";
import type { CatalogQuery } from "@/lib/data/queries";
import type {
  BaselineMetadata,
  CatalogAnalytics,
  CatalogueRepository,
  CatalogPage,
  CurrentState,
  DegradedRunInput,
  Distribution,
  HistoryPoint,
  ObjectSummary,
  ProviderCacheEntry,
  ProviderCacheMetadata,
  ProviderCacheRepository,
  SyncCandidate,
  SyncDiff,
  SyncLockRepository,
  SyncRunSummary,
  WriteSnapshotInput,
  WriteSnapshotMeta,
  WriteSnapshotResult,
} from "@/lib/data/repositories/types";

const OBJECT_COLUMNS = `
  norad_id, name, international_designator, object_type, source_object_type,
  owner_name, launch_date, launch_site, ops_status, source_ops_status, decay_date,
  elements, derived, tle, sources, updated_at
`;

const OBJECT_INSERT_COLUMNS = [
  "norad_id",
  "name",
  "name_key",
  "international_designator",
  "object_type",
  "source_object_type",
  "owner_name",
  "launch_date",
  "launch_site",
  "ops_status",
  "source_ops_status",
  "decay_date",
  "elements",
  "derived",
  "tle",
  "sources",
  "updated_at",
  "element_epoch",
  "element_set_no",
  "mean_altitude_km",
  "inclination",
  "period_minutes",
  "apogee_km",
  "perigee_km",
  "orbit_class",
  "has_elements",
  "record_hash",
] as const;

function iso(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === "string" && value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function jsonValue<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

function number(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

function idArray(value: unknown): number[] {
  return Array.isArray(value) ? value.map(number) : [];
}

function emptySyncDiff(): SyncDiff {
  return {
    newIds: [],
    updatedIds: [],
    updatedElementIds: [],
    unchangedCount: 0,
    olderSkippedCount: 0,
    removalSkippedCount: 0,
    removals: [],
  };
}

function mapObject(row: QueryResultRow): OrbitalObject {
  const elements = jsonValue<OrbitalElements>(row.elements);
  return {
    noradId: number(row.norad_id),
    internationalDesignator: row.international_designator ?? null,
    name: String(row.name),
    objectType: row.object_type,
    sourceObjectType: row.source_object_type ?? null,
    owner: row.owner_name ?? null,
    launchDate: row.launch_date ?? null,
    launchSite: row.launch_site ?? null,
    opsStatus: row.ops_status,
    sourceOpsStatus: row.source_ops_status ?? null,
    decayDate: row.decay_date ?? null,
    elements,
    tle: jsonValue<[string, string]>(row.tle),
    derived: jsonValue<DerivedOrbit>(row.derived),
    sources: Array.isArray(row.sources) ? row.sources.map(String) : [],
    updatedAt: iso(row.updated_at) ?? new Date(0).toISOString(),
  };
}

function mapProviderRun(row: QueryResultRow): ProviderRun {
  return {
    name: String(row.name),
    status: row.status as ProviderRun["status"],
    records: number(row.records),
    fetchedAt: iso(row.fetched_at) ?? new Date(0).toISOString(),
    providerEpoch: iso(row.provider_epoch),
    error: row.error ?? null,
    cached: Boolean(row.cached),
    failureKind: (row.failure_kind ?? "none") as ProviderFailureKind,
    httpStatus: row.http_status === null || row.http_status === undefined ? null : number(row.http_status),
    downloaded: number(row.downloaded ?? 0),
    validated: number(row.validated ?? row.records ?? 0),
    rejected: number(row.rejected ?? 0),
    duplicates: number(row.duplicates ?? 0),
    expected: row.expected === null || row.expected === undefined ? null : number(row.expected),
    cacheAgeMs: row.cache_age_ms === null || row.cache_age_ms === undefined ? null : number(row.cache_age_ms),
    note: row.note ?? null,
  };
}

function mapChange(row: QueryResultRow): CatalogChange {
  return {
    noradId: number(row.norad_id),
    name: String(row.name),
    kind: row.kind,
    at: iso(row.at) ?? new Date(0).toISOString(),
    detail: row.detail ?? null,
  };
}

function objectValues(object: OrbitalObject): unknown[] {
  const epoch = iso(object.elements?.epoch);
  return [
    object.noradId,
    object.name,
    object.name.toLowerCase(),
    object.internationalDesignator ?? null,
    object.objectType,
    object.sourceObjectType ?? null,
    object.owner ?? null,
    object.launchDate || null,
    object.launchSite || null,
    object.opsStatus,
    object.sourceOpsStatus || null,
    object.decayDate || null,
    object.elements ? JSON.stringify(object.elements) : null,
    object.derived ? JSON.stringify(object.derived) : null,
    object.tle ? JSON.stringify(object.tle) : null,
    object.sources,
    iso(object.updatedAt) ?? new Date().toISOString(),
    epoch,
    object.elements?.elementSetNo ?? null,
    object.derived?.meanAltitudeKm ?? null,
    object.elements?.inclination ?? null,
    object.derived?.periodMinutes ?? null,
    object.derived?.apogeeKm ?? null,
    object.derived?.perigeeKm ?? null,
    object.derived?.orbitClass ?? null,
    Boolean(object.elements),
    hashOrbitalObject(object),
  ];
}

function placeholders(start: number, width: number): string {
  return Array.from({ length: width }, (_, index) => `$${start + index}`).join(", ");
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

async function upsertObjects(client: TransactionClient, objects: readonly OrbitalObject[]): Promise<void> {
  const width = OBJECT_INSERT_COLUMNS.length;
  const updates = OBJECT_INSERT_COLUMNS.filter((column) => column !== "norad_id")
    .map((column) => `${column} = EXCLUDED.${column}`)
    .join(", ");
  for (const batch of chunks(objects, 300)) {
    const values = batch.flatMap(objectValues);
    const rows = batch.map((_, index) => `(${placeholders(index * width + 1, width)})`).join(", ");
    await client.query(
      `INSERT INTO orbital_objects (${OBJECT_INSERT_COLUMNS.join(", ")})
       VALUES ${rows}
       ON CONFLICT (norad_id) DO UPDATE SET ${updates}`,
      values,
    );
  }
}

async function insertSyncRun(
  client: TransactionClient,
  input: {
    startedAt: string;
    generatedAt: string;
    durationMs: number;
    status: "ok" | "degraded";
    objectCount: number;
    publishedCatalogueCount: number | null;
    newObjects: number;
    updatedElements: number;
    failedGroups: string[];
    degradedGroups: string[];
    completeness: SyncCompleteness;
    byType: Record<string, number>;
  },
): Promise<number> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO sync_runs (
       started_at, generated_at, status, duration_ms, object_count,
       published_catalogue_count, new_objects, updated_elements,
       failed_groups, degraded_groups, completeness, by_type
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb)
     RETURNING id`,
    [
      input.startedAt,
      input.generatedAt,
      input.status,
      Math.max(0, Math.round(input.durationMs)),
      input.objectCount,
      input.publishedCatalogueCount,
      input.newObjects,
      input.updatedElements,
      JSON.stringify(input.failedGroups),
      JSON.stringify(input.degradedGroups),
      JSON.stringify(input.completeness),
      JSON.stringify(input.byType),
    ],
  );
  return number(result.rows[0].id);
}

async function insertProviderRuns(
  client: TransactionClient,
  syncRunId: number,
  providers: readonly ProviderRun[],
): Promise<void> {
  const columns = [
    "sync_run_id",
    "name",
    "status",
    "records",
    "fetched_at",
    "provider_epoch",
    "error",
    "cached",
    "failure_kind",
    "http_status",
    "downloaded",
    "validated",
    "rejected",
    "duplicates",
    "expected",
    "cache_age_ms",
    "note",
  ];
  const width = columns.length;
  for (const batch of chunks(providers, 200)) {
    const values = batch.flatMap((provider) => [
      syncRunId,
      provider.name,
      provider.status,
      provider.records,
      provider.fetchedAt,
      provider.providerEpoch,
      provider.error,
      provider.cached,
      provider.failureKind,
      provider.httpStatus,
      provider.downloaded,
      provider.validated,
      provider.rejected,
      provider.duplicates,
      provider.expected,
      provider.cacheAgeMs,
      provider.note,
    ]);
    const rows = batch.map((_, index) => `(${placeholders(index * width + 1, width)})`).join(", ");
    await client.query(
      `INSERT INTO provider_runs (${columns.join(", ")}) VALUES ${rows}`,
      values,
    );
  }
}

async function insertChanges(
  client: TransactionClient,
  syncRunId: number,
  changes: readonly CatalogChange[],
): Promise<void> {
  const columns = ["sync_run_id", "norad_id", "name", "kind", "at", "detail"];
  const width = columns.length;
  for (const batch of chunks(changes, 200)) {
    const values = batch.flatMap((change) => [
      syncRunId,
      change.noradId,
      change.name,
      change.kind,
      change.at,
      change.detail,
    ]);
    const rows = batch.map((_, index) => `(${placeholders(index * width + 1, width)})`).join(", ");
    await client.query(
      `INSERT INTO catalogue_changes (${columns.join(", ")}) VALUES ${rows}`,
      values,
    );
  }
}

export class PostgresCatalogueRepository implements CatalogueRepository {
  async getCurrentState(): Promise<CurrentState | null> {
    const row = await queryOne<QueryResultRow>(
      `SELECT sync_run_id, generated_at, published_catalogue_count FROM catalogue_state WHERE singleton = true`,
    );
    if (!row) return null;
    return {
      syncRunId: number(row.sync_run_id),
      generatedAt: iso(row.generated_at) ?? new Date(0).toISOString(),
      publishedCatalogueCount: row.published_catalogue_count === null ? null : number(row.published_catalogue_count),
    };
  }

  async getLastSyncAt(): Promise<string | null> {
    const state = await this.getCurrentState();
    return state?.generatedAt ?? null;
  }

  async getStats(): Promise<CatalogStats> {
    const [row, state] = await Promise.all([
      queryOne<QueryResultRow>(
        `SELECT
           count(*)::int AS total_objects,
           count(*) FILTER (WHERE object_type = 'DEBRIS')::int AS debris,
           count(*) FILTER (WHERE object_type = 'ROCKET_BODY')::int AS rocket_bodies,
           count(*) FILTER (WHERE object_type = 'PAYLOAD' AND ops_status = 'OPERATIONAL')::int AS active_payloads,
           count(*) FILTER (WHERE has_elements)::int AS with_elements,
           min(element_epoch) AS oldest_epoch,
           max(element_epoch) AS newest_epoch
         FROM orbital_objects`,
      ),
      this.getCurrentState(),
    ]);
    const total = number(row?.total_objects ?? 0);
    const debris = number(row?.debris ?? 0);
    const rocketBodies = number(row?.rocket_bodies ?? 0);
    const activePayloads = number(row?.active_payloads ?? 0);
    return {
      totalObjects: total,
      cataloguedDebris: debris,
      activePayloads,
      rocketBodies,
      otherObjects: Math.max(0, total - debris - rocketBodies - activePayloads),
      withOrbitalData: number(row?.with_elements ?? 0),
      publishedCatalogueCount: state?.publishedCatalogueCount ?? null,
      lastSync: state?.generatedAt ?? null,
      oldestElementEpoch: iso(row?.oldest_epoch),
      newestElementEpoch: iso(row?.newest_epoch),
    };
  }

  async getAnalytics(): Promise<CatalogAnalytics> {
    const [byType, byOrbitClass, byOwner, byAltitudeBand, byInclinationBand, missing] = await Promise.all([
      query<QueryResultRow>(
        `SELECT object_type AS label, count(*)::int AS value FROM orbital_objects
         GROUP BY object_type ORDER BY value DESC, label`,
      ),
      query<QueryResultRow>(
        `SELECT coalesce(orbit_class, 'UNAVAILABLE') AS label, count(*)::int AS value
         FROM orbital_objects GROUP BY label ORDER BY value DESC, label`,
      ),
      query<QueryResultRow>(
        `SELECT coalesce(nullif(owner_name, ''), 'UNAVAILABLE') AS label, count(*)::int AS value
         FROM orbital_objects GROUP BY label ORDER BY value DESC, label LIMIT 15`,
      ),
      query<QueryResultRow>(
        `WITH bands(ord, label, min_km, max_km) AS (
           VALUES
             (1, 'LEO < 2,000 km', '-Infinity'::float8, 2000),
             (2, '2,000–8,000 km', 2000, 8000),
             (3, '8,000–20,000 km', 8000, 20000),
             (4, 'MEO 20,000–35,000 km', 20000, 35000),
             (5, 'GEO 35,000–36,500 km', 35000, 36500),
             (6, 'HEO > 36,500 km', 36500, 'Infinity'::float8)
         )
         SELECT b.label, count(o.norad_id)::int AS value
         FROM bands b
         LEFT JOIN orbital_objects o
           ON o.mean_altitude_km >= b.min_km AND o.mean_altitude_km < b.max_km
         GROUP BY b.ord, b.label ORDER BY b.ord`,
      ),
      query<QueryResultRow>(
        `WITH bands(ord, label, min_deg, max_deg) AS (
           VALUES
             (1, '0–20°', 0, 20),
             (2, '20–45°', 20, 45),
             (3, '45–70°', 45, 70),
             (4, '70–90°', 70, 90),
             (5, '90–110°', 90, 110),
             (6, '110–180°', 110, 180)
         )
         SELECT b.label, count(o.norad_id)::int AS value
         FROM bands b
         LEFT JOIN orbital_objects o
           ON o.inclination >= b.min_deg AND o.inclination < b.max_deg
         GROUP BY b.ord, b.label ORDER BY b.ord`,
      ),
      queryOne<QueryResultRow>(`SELECT count(*)::int AS value FROM orbital_objects WHERE NOT has_elements`),
    ]);
    const distributions = (rows: QueryResultRow[]): Distribution[] =>
      rows.map((row) => ({ label: String(row.label), value: number(row.value) }));
    return {
      byType: distributions(byType.rows),
      byOrbitClass: distributions(byOrbitClass.rows),
      byOwner: distributions(byOwner.rows),
      byAltitudeBand: distributions(byAltitudeBand.rows),
      byInclinationBand: distributions(byInclinationBand.rows),
      missingElements: number(missing?.value ?? 0),
    };
  }

  async getHistory(limit: number): Promise<HistoryPoint[]> {
    const result = await query<QueryResultRow>(
      `SELECT at, published_catalogue_count, objects_with_elements, by_type
       FROM (
         SELECT generated_at AS at, published_catalogue_count, object_count AS objects_with_elements, by_type
         FROM sync_runs
         WHERE status IN ('ok', 'degraded')
         ORDER BY generated_at DESC, id DESC
         LIMIT $1
       ) recent
       ORDER BY at ASC`,
      [limit],
    );
    return result.rows.map((row) => ({
      at: iso(row.at) ?? new Date(0).toISOString(),
      publishedCatalogueCount: row.published_catalogue_count === null ? null : number(row.published_catalogue_count),
      objectsWithElements: number(row.objects_with_elements),
      catalogueSize: number(row.objects_with_elements),
      byType: jsonValue<Record<string, number>>(row.by_type) ?? {},
    }));
  }

  async getSyncRuns(limit: number): Promise<SyncRunSummary[]> {
    const result = await query<QueryResultRow>(
      `SELECT id, started_at, generated_at, status, duration_ms, object_count,
              published_catalogue_count, new_objects, updated_elements,
              failed_groups, degraded_groups, completeness
       FROM sync_runs
       ORDER BY generated_at DESC, id DESC
       LIMIT $1`,
      [limit],
    );
    return result.rows.map((row) => ({
      id: number(row.id),
      startedAt: iso(row.started_at) ?? new Date(0).toISOString(),
      generatedAt: iso(row.generated_at) ?? new Date(0).toISOString(),
      status: row.status,
      durationMs: number(row.duration_ms),
      objectCount: number(row.object_count),
      publishedCatalogueCount: row.published_catalogue_count === null ? null : number(row.published_catalogue_count),
      newObjects: number(row.new_objects),
      updatedElements: number(row.updated_elements),
      failedGroups: jsonValue<string[]>(row.failed_groups) ?? [],
      degradedGroups: jsonValue<string[]>(row.degraded_groups) ?? [],
      completeness: jsonValue<SyncCompleteness>(row.completeness),
    }));
  }

  async getChanges(limit: number): Promise<CatalogChange[]> {
    const result = await query<QueryResultRow>(
      `SELECT norad_id, name, kind, at, detail
       FROM catalogue_changes
       ORDER BY at DESC, id DESC
       LIMIT $1`,
      [limit],
    );
    return result.rows.map(mapChange);
  }

  async getProviderRuns(): Promise<ProviderRun[]> {
    const result = await query<QueryResultRow>(
      `SELECT name, status, records, fetched_at, provider_epoch, error, cached,
              failure_kind, http_status, downloaded, validated, rejected, duplicates,
              expected, cache_age_ms, note
       FROM provider_runs
       WHERE sync_run_id = (SELECT sync_run_id FROM catalogue_state WHERE singleton = true)
       ORDER BY id`,
    );
    return result.rows.map(mapProviderRun);
  }

  async getObject(noradId: number): Promise<OrbitalObject | null> {
    const row = await queryOne<QueryResultRow>(
      `SELECT ${OBJECT_COLUMNS} FROM orbital_objects WHERE norad_id = $1`,
      [noradId],
    );
    return row ? mapObject(row) : null;
  }

  async getObjectsByIds(ids: readonly number[]): Promise<OrbitalObject[]> {
    if (ids.length === 0) return [];
    const result = await query<QueryResultRow>(
      `SELECT ${OBJECT_COLUMNS} FROM orbital_objects WHERE norad_id = ANY($1::int[]) ORDER BY norad_id`,
      [[...ids]],
    );
    return result.rows.map(mapObject);
  }

  async getSummaries(limit: number): Promise<ObjectSummary[]> {
    const result = await query<QueryResultRow>(
      `SELECT norad_id, name, object_type, mean_altitude_km, element_epoch
       FROM orbital_objects
       WHERE has_elements
       ORDER BY md5(norad_id::text), norad_id
       LIMIT $1`,
      [limit],
    );
    return result.rows.map((row) => ({
      noradId: number(row.norad_id),
      name: String(row.name),
      objectType: row.object_type,
      meanAltitudeKm: row.mean_altitude_km === null ? null : number(row.mean_altitude_km),
      epoch: iso(row.element_epoch),
    }));
  }

  async getPropagationObjects(limit: number): Promise<OrbitalObject[]> {
    // Conjunction screening needs only the element set and display labels.
    // Avoid transferring the full catalogue rows, which times out on large catalogues.
    const result = await query<QueryResultRow>(
      `SELECT norad_id, name, object_type, elements
       FROM orbital_objects WHERE has_elements ORDER BY norad_id LIMIT $1`,
      [limit],
    );
    return result.rows.map((row) => ({
      noradId: number(row.norad_id),
      name: String(row.name),
      objectType: row.object_type,
      internationalDesignator: null,
      sourceObjectType: null,
      owner: null,
      launchDate: null,
      launchSite: null,
      opsStatus: "UNKNOWN",
      sourceOpsStatus: null,
      decayDate: null,
      elements: jsonValue<OrbitalElements>(row.elements),
      tle: null,
      derived: null,
      sources: [],
      updatedAt: new Date(0).toISOString(),
    }));
  }

  async getBaselineMetadata(ids: readonly number[]): Promise<BaselineMetadata[]> {
    if (ids.length === 0) return [];
    const result = await query<QueryResultRow>(
      `SELECT norad_id, name, international_designator, object_type, source_object_type,
              owner_name, launch_date, launch_site, ops_status, source_ops_status, decay_date
       FROM orbital_objects WHERE norad_id = ANY($1::int[])`,
      [ids],
    );
    return result.rows.map((row) => ({
      noradId: number(row.norad_id),
      name: String(row.name),
      internationalDesignator: row.international_designator ?? null,
      objectType: row.object_type,
      sourceObjectType: row.source_object_type ?? null,
      owner: row.owner_name ?? null,
      launchDate: row.launch_date ?? null,
      launchSite: row.launch_site ?? null,
      opsStatus: row.ops_status,
      sourceOpsStatus: row.source_ops_status ?? null,
      decayDate: row.decay_date ?? null,
    }));
  }

  async compareSyncBaseline(
    candidates: readonly SyncCandidate[],
    satcatSafe: boolean,
    trustedSources: readonly string[],
  ): Promise<SyncDiff> {
    const payload = JSON.stringify(
      candidates.map((candidate) => ({
        noradId: candidate.noradId,
        recordHash: candidate.recordHash,
        elementEpoch: candidate.elementEpoch,
        elementSetNo: candidate.elementSetNo,
      })),
    );
    const row = await queryOne<QueryResultRow>(
      `WITH incoming AS (
         SELECT (value->>'noradId')::int AS norad_id,
                value->>'recordHash' AS record_hash,
                NULLIF(value->>'elementEpoch', '')::timestamptz AS element_epoch,
                (value->>'elementSetNo')::int AS element_set_no
         FROM jsonb_array_elements($1::jsonb) AS value
       ),
       trusted AS (
         SELECT unnest($3::text[]) AS source
       ),
       classified AS (
         SELECT i.norad_id,
                o.norad_id AS prior_id,
                o.record_hash AS prior_hash,
                o.element_epoch AS prior_epoch,
                o.element_set_no AS prior_set_no,
                i.element_epoch,
                i.element_set_no,
                CASE
                  WHEN o.norad_id IS NULL THEN 'new'
                  WHEN o.record_hash = i.record_hash THEN 'unchanged'
                  WHEN o.element_epoch IS NOT NULL AND i.element_epoch IS NOT NULL AND (
                    i.element_epoch < o.element_epoch OR (
                      i.element_epoch = o.element_epoch
                      AND COALESCE(i.element_set_no, 0) < COALESCE(o.element_set_no, 0)
                    )
                  ) THEN 'older'
                  ELSE 'updated'
                END AS action
         FROM incoming i
         LEFT JOIN orbital_objects o ON o.norad_id = i.norad_id
       ),
       source_ok AS (
         SELECT o.norad_id
         FROM orbital_objects o
         WHERE o.sources <> '{}'::text[]
           AND NOT EXISTS (
             SELECT 1 FROM unnest(o.sources) AS s
             WHERE NOT EXISTS (SELECT 1 FROM trusted t WHERE t.source = s)
           )
       ),
       removal AS (
         SELECT o.norad_id, o.name
         FROM orbital_objects o
         LEFT JOIN incoming i ON i.norad_id = o.norad_id
         JOIN source_ok ok ON ok.norad_id = o.norad_id
         WHERE i.norad_id IS NULL AND o.decay_date IS NULL AND $2::boolean
       ),
       removal_skipped AS (
         SELECT o.norad_id
         FROM orbital_objects o
         LEFT JOIN incoming i ON i.norad_id = o.norad_id
         WHERE i.norad_id IS NULL AND o.decay_date IS NULL
           AND NOT ($2::boolean AND EXISTS (SELECT 1 FROM source_ok ok WHERE ok.norad_id = o.norad_id))
       )
       SELECT
         COALESCE((SELECT array_agg(norad_id ORDER BY norad_id) FROM classified WHERE action = 'new'), '{}'::int[]) AS new_ids,
         COALESCE((SELECT array_agg(norad_id ORDER BY norad_id) FROM classified WHERE action = 'updated'), '{}'::int[]) AS updated_ids,
         COALESCE((SELECT array_agg(norad_id ORDER BY norad_id) FROM classified
                   WHERE action = 'updated'
                     AND (prior_epoch IS DISTINCT FROM element_epoch OR prior_set_no IS DISTINCT FROM element_set_no)), '{}'::int[]) AS updated_element_ids,
         (SELECT count(*)::int FROM classified WHERE action = 'unchanged') AS unchanged_count,
         (SELECT count(*)::int FROM classified WHERE action = 'older') AS older_skipped_count,
         (SELECT count(*)::int FROM removal_skipped) AS removal_skipped_count,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('noradId', norad_id, 'name', name) ORDER BY norad_id)
                   FROM removal), '[]'::jsonb) AS removals`,
      [payload, satcatSafe, trustedSources],
    );
    if (!row) return emptySyncDiff();
    return {
      newIds: idArray(row.new_ids),
      updatedIds: idArray(row.updated_ids),
      updatedElementIds: idArray(row.updated_element_ids),
      unchangedCount: number(row.unchanged_count ?? 0),
      olderSkippedCount: number(row.older_skipped_count ?? 0),
      removalSkippedCount: number(row.removal_skipped_count ?? 0),
      removals: jsonValue<Array<{ noradId: number; name: string }>>(row.removals) ?? [],
    };
  }

  async queryCatalog(queryInput: CatalogQuery): Promise<CatalogPage> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const add = (condition: string, ...values: unknown[]): void => {
      const markers = values.map((value) => {
        params.push(value);
        return `$${params.length}`;
      });
      let markerIndex = 0;
      conditions.push(condition.replace(/\?/g, () => markers[markerIndex++]));
    };

    if (queryInput.type) add("object_type = ?", queryInput.type);
    if (queryInput.orbit) add("orbit_class = ?", queryInput.orbit);
    if (queryInput.minAltitude !== undefined) add("mean_altitude_km >= ?", queryInput.minAltitude);
    if (queryInput.maxAltitude !== undefined) add("mean_altitude_km <= ?", queryInput.maxAltitude);

    const needle = queryInput.q?.trim().toLowerCase() ?? "";
    if (needle) {
      const numericNeedle = /^\d{1,6}$/.test(needle) ? Number(needle) : null;
      const parts: string[] = [];
      const like = `%${needle}%`;
      const nameMarker = params.length + 1;
      params.push(like);
      const intlMarker = params.length + 1;
      params.push(like);
      parts.push(`name_key LIKE $${nameMarker}`, `coalesce(international_designator, '') LIKE $${intlMarker}`);
      if (numericNeedle !== null) {
        const idMarker = params.length + 1;
        params.push(numericNeedle);
        parts.push(`norad_id = $${idMarker}`);
      }
      conditions.push(`(${parts.join(" OR ")})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const sortColumns: Record<CatalogQuery["sort"], string> = {
      noradId: "norad_id",
      name: "name_key",
      objectType: "object_type",
      altitude: "mean_altitude_km",
      inclination: "inclination",
      period: "period_minutes",
      epoch: "element_epoch",
      apogee: "apogee_km",
      perigee: "perigee_km",
    };
    const column = sortColumns[queryInput.sort];
    const direction = queryInput.order === "desc" ? "DESC" : "ASC";
    const orderBy = `ORDER BY (${column} IS NULL), ${column} ${direction}, norad_id ASC`;

    const count = await queryOne<QueryResultRow>(
      `SELECT count(*)::int AS total FROM orbital_objects ${where}`,
      params,
    );
    const offset = (queryInput.page - 1) * queryInput.limit;
    const pageParams = [...params, queryInput.limit, offset];
    const rows = await query<QueryResultRow>(
      `SELECT ${OBJECT_COLUMNS} FROM orbital_objects ${where} ${orderBy} LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
      pageParams,
    );
    return {
      items: rows.rows.map(mapObject),
      total: number(count?.total ?? 0),
      page: queryInput.page,
      limit: queryInput.limit,
    };
  }

  async writeSnapshot(input: WriteSnapshotInput, meta: WriteSnapshotMeta): Promise<WriteSnapshotResult> {
    return withTransaction(async (client) => {
      const syncRunId = await insertSyncRun(client, {
        startedAt: meta.startedAt,
        generatedAt: input.generatedAt,
        durationMs: meta.durationMs,
        status: meta.status,
        objectCount: 0,
        publishedCatalogueCount: input.publishedCatalogueCount,
        newObjects: meta.newObjects,
        updatedElements: meta.updatedElements,
        failedGroups: meta.failedGroups,
        degradedGroups: meta.degradedGroups,
        completeness: meta.completeness,
        byType: {},
      });
      await insertProviderRuns(client, syncRunId, input.providers);
      if (input.removedNoradIds.length) {
        await client.query("DELETE FROM orbital_objects WHERE norad_id = ANY($1::int[])", [input.removedNoradIds]);
      }
      await upsertObjects(client, input.objectsToUpsert);
      const objectCount = await liveObjectCount(client);
      const byType = await liveByType(client);
      const completeness = { ...meta.completeness, finalCatalogueSize: objectCount };
      await client.query(
        `UPDATE sync_runs
         SET object_count = $1, by_type = $2::jsonb, completeness = $3::jsonb
         WHERE id = $4`,
        [objectCount, JSON.stringify(byType), JSON.stringify(completeness), syncRunId],
      );
      await insertChanges(client, syncRunId, input.changes);
      await client.query(
        `INSERT INTO catalogue_state (singleton, sync_run_id, generated_at, published_catalogue_count)
         VALUES (true, $1, $2, $3)
         ON CONFLICT (singleton) DO UPDATE SET
           sync_run_id = EXCLUDED.sync_run_id,
           generated_at = EXCLUDED.generated_at,
           published_catalogue_count = EXCLUDED.published_catalogue_count,
           updated_at = now()`,
        [syncRunId, input.generatedAt, input.publishedCatalogueCount],
      );
      // Retain the run referenced by catalogue_state: it FK-cascades the state row.
      await client.query(
        `DELETE FROM sync_runs
         WHERE generated_at < now() - interval '90 days'
           AND id <> (SELECT sync_run_id FROM catalogue_state WHERE singleton = true)`,
      );
      return { syncRunId, objectCount };
    });
  }

  async recordDegradedRun(input: DegradedRunInput): Promise<void> {
    await withTransaction(async (client) => {
      const objectCount = await liveObjectCount(client);
      const byType = await liveByType(client);
      const completeness = { ...input.completeness, finalCatalogueSize: objectCount };
      const syncRunId = await insertSyncRun(client, {
        startedAt: input.startedAt,
        generatedAt: input.generatedAt,
        durationMs: Date.parse(input.generatedAt) - Date.parse(input.startedAt),
        status: "degraded",
        objectCount,
        publishedCatalogueCount: null,
        newObjects: 0,
        updatedElements: 0,
        failedGroups: input.failedGroups,
        degradedGroups: input.degradedGroups,
        completeness,
        byType,
      });
      await insertProviderRuns(client, syncRunId, input.providers);
    });
  }
}

async function liveObjectCount(client: TransactionClient): Promise<number> {
  const result = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM orbital_objects");
  return number(result.rows[0]?.count ?? 0);
}

async function liveByType(client: TransactionClient): Promise<Record<string, number>> {
  const result = await client.query<{ object_type: string; count: number }>(
    "SELECT object_type, count(*)::int AS count FROM orbital_objects GROUP BY object_type",
  );
  return Object.fromEntries(result.rows.map((row) => [row.object_type, number(row.count)]));
}

export class PostgresProviderCacheRepository implements ProviderCacheRepository {
  async get<T>(key: string): Promise<ProviderCacheEntry<T> | null> {
    const row = await queryOne<QueryResultRow>(
      `SELECT payload, fetched_at FROM provider_cache WHERE key = $1`,
      [key],
    );
    if (!row) return null;
    return {
      data: jsonValue<T>(row.payload) as T,
      fetchedAt: iso(row.fetched_at) ?? new Date(0).toISOString(),
    };
  }

  async getMetadata(key: string): Promise<ProviderCacheMetadata | null> {
    const row = await queryOne<QueryResultRow>(
      `SELECT fetched_at,
              CASE
                WHEN jsonb_typeof(payload) = 'array' THEN jsonb_array_length(payload)
                WHEN jsonb_typeof(payload -> 'records') = 'array' THEN jsonb_array_length(payload -> 'records')
                ELSE NULL
              END AS records
       FROM provider_cache WHERE key = $1`,
      [key],
    );
    if (!row) return null;
    return {
      fetchedAt: iso(row.fetched_at) ?? new Date(0).toISOString(),
      records: row.records === null || row.records === undefined ? null : number(row.records),
    };
  }

  async set<T>(key: string, data: T, fetchedAt: string): Promise<void> {
    await query(
      `INSERT INTO provider_cache (key, fetched_at, payload)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (key) DO UPDATE SET
         fetched_at = EXCLUDED.fetched_at,
         payload = EXCLUDED.payload,
         updated_at = now()`,
      [key, fetchedAt, JSON.stringify(data)],
    );
  }
}

/**
 * A pooled read timeout must not leave a lease that looks live for the full
 * 15-minute TTL. Retry the owner-scoped delete on a short-lived direct client,
 * then rely on expiry if the database is genuinely unreachable.
 */
async function releaseSyncLeaseDirectly(name: string, token: string): Promise<boolean> {
  let env;
  try {
    env = readServerEnv();
  } catch {
    return false;
  }
  const client = new Client({
    ...(await connectionConfig(
      env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL,
      "orbital-watch-lock-release",
      `${env.PG_SCHEMA},public`,
    )),
    connectionTimeoutMillis: 10_000,
    query_timeout: 10_000,
    statement_timeout: 10_000,
  });
  try {
    await client.connect();
    await client.query("SELECT set_config('search_path', $1, false)", [`${env.PG_SCHEMA},public`]);
    await client.query("DELETE FROM sync_locks WHERE name = $1 AND owner_token = $2", [name, token]);
    return true;
  } catch (error) {
    const cause = error as { code?: unknown; message?: unknown; name?: unknown };
    console.warn("[orbital-watch] sync lock cleanup fallback failed", {
      name: typeof cause.name === "string" ? cause.name.slice(0, 80) : undefined,
      code: typeof cause.code === "string" ? cause.code.slice(0, 40) : undefined,
      message: typeof cause.message === "string" ? cause.message.slice(0, 200) : undefined,
    });
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

export class PostgresSyncLockRepository implements SyncLockRepository {
  async acquire(name: string, ttlMs: number): Promise<string | null> {
    const token = randomUUID();
    const row = await queryOne<{ owner_token: string }>(
      `INSERT INTO sync_locks (name, owner_token, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3::double precision / 1000.0))
       ON CONFLICT (name) DO UPDATE SET
         owner_token = EXCLUDED.owner_token,
         expires_at = EXCLUDED.expires_at
       WHERE sync_locks.expires_at <= now()
       RETURNING owner_token`,
      [name, token, ttlMs],
    );
    return row?.owner_token ?? null;
  }

  async release(name: string, token: string): Promise<void> {
    try {
      await query(`DELETE FROM sync_locks WHERE name = $1 AND owner_token = $2`, [name, token]);
    } catch {
      // The pooled query logs safe metadata. Cleanup is best-effort: the
      // owner-scoped direct retry prevents a stale lease, and expiry remains
      // the final recovery path if the database is unavailable.
      await releaseSyncLeaseDirectly(name, token);
    }
  }

  async isHeld(name: string): Promise<boolean> {
    const row = await queryOne<{ present: boolean }>(
      `SELECT true AS present FROM sync_locks WHERE name = $1 AND expires_at > now()`,
      [name],
    );
    return Boolean(row?.present);
  }
}

export const SYNC_LOCK_NAME = "catalogue-sync";
export const SYNC_LOCK_TTL_MS = CONFIG.syncLeaseMs;
