import pg from "pg";
import { connectionConfig } from "../../scripts/db-config.mjs";
import { loadLocalEnv } from "../../scripts/load-env.mjs";

loadLocalEnv(process.cwd());

const { Client } = pg;
const schema = process.env.PG_SCHEMA ?? "orbital_watch_e2e";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) throw new Error("Invalid PG_SCHEMA");

const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to seed E2E fixtures");

const config = await connectionConfig(connectionString, "orbital-watch-e2e-seed");
const client = new Client({ ...config, options: `-c search_path=${schema},public` });

const EARTH_RADIUS_KM = 6378.137;
const MU = 398600.4418;
// Keep the fixture snapshot fresh so health/staleness assertions do not start
// failing as wall-clock time moves past the fixed element epoch.
const fetchedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const previousFetchedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
const epoch = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();

function derive(elements) {
  const meanMotionRad = elements.meanMotion * (2 * Math.PI) / 86400;
  const semiMajorAxisKm = Math.cbrt(MU / (meanMotionRad * meanMotionRad));
  return {
    semiMajorAxisKm,
    apogeeKm: semiMajorAxisKm * (1 + elements.eccentricity) - EARTH_RADIUS_KM,
    perigeeKm: semiMajorAxisKm * (1 - elements.eccentricity) - EARTH_RADIUS_KM,
    meanAltitudeKm: semiMajorAxisKm - EARTH_RADIUS_KM,
    periodMinutes: 1440 / elements.meanMotion,
    meanVelocityKmS: Math.sqrt(MU / semiMajorAxisKm),
    orbitClass: "LEO",
  };
}

function object(index, noradId, name, objectType, opsStatus, sourceType, owner) {
  const elements = {
    epoch,
    meanMotion: 15 + index * 0.002,
    eccentricity: 0.001 + index * 0.0002,
    inclination: 51.6 + index * 0.15,
    raan: 10 + index * 0.4,
    argPerigee: 20,
    meanAnomaly: 30 + index * 0.05,
    bstar: 0.0001,
    meanMotionDot: 0,
    meanMotionDdot: 0,
    ephemerisType: 0,
    classificationType: "U",
    elementSetNo: 999 + index,
    revAtEpoch: 1,
  };
  return {
    noradId,
    name,
    nameKey: name.toLowerCase(),
    internationalDesignator: `2026-001${String.fromCharCode(65 + index)}`,
    objectType,
    sourceObjectType: sourceType,
    ownerName: owner,
    launchDate: "2026-01-01",
    launchSite: "TYMSC",
    opsStatus,
    sourceOpsStatus: opsStatus === "OPERATIONAL" ? "+" : "",
    decayDate: null,
    elements,
    derived: derive(elements),
    tle: null,
    sources: ["active"],
    updatedAt: fetchedAt,
    elementEpoch: epoch,
    elementSetNo: elements.elementSetNo,
    meanAltitudeKm: derive(elements).meanAltitudeKm,
    inclination: elements.inclination,
    periodMinutes: derive(elements).periodMinutes,
    apogeeKm: derive(elements).apogeeKm,
    perigeeKm: derive(elements).perigeeKm,
    orbitClass: "LEO",
    hasElements: true,
    recordHash: `e2e-${index}`,
  };
}

const objects = [
  object(0, 60001, "E2E ALPHA", "PAYLOAD", "OPERATIONAL", "PAY", "E2E LABS"),
  object(1, 60002, "E2E BRAVO", "PAYLOAD", "NONOPERATIONAL", "PAY", "E2E LABS"),
  object(2, 60003, "E2E DEBRIS", "DEBRIS", "UNKNOWN", "DEB", "E2E LABS"),
  object(3, 60004, "E2E UNKNOWN", "UNKNOWN", "UNKNOWN", "", ""),
];

const byType = { PAYLOAD: 2, DEBRIS: 1, UNKNOWN: 1 };

const latestCompleteness = {
  groupsExpected: 15,
  groupsAttempted: 2,
  groupsSuccessful: 2,
  groupsFailed: 0,
  groupsStale: 0,
  groupsIncomplete: 0,
  groupsNotVerified: 0,
  groupsCovered: 1,
  recordsDownloaded: 8,
  recordsCached: 0,
  recordsValidated: 8,
  recordsInvalid: 0,
  recordsDuplicate: 0,
  recordsInserted: 1,
  recordsUpdated: 1,
  recordsUnchanged: 2,
  recordsOlderSkipped: 0,
  recordsRemoved: 0,
  recordsRemovalSkipped: 0,
  finalCatalogueSize: 4,
};

try {
  await client.connect();
  await client.query("BEGIN");
  await client.query(
    "TRUNCATE catalogue_changes, provider_runs, catalogue_state, orbital_objects, sync_runs, provider_cache, sync_locks RESTART IDENTITY CASCADE",
  );

  async function insertRun(generatedAt, objectCount, completeness = null) {
    const result = await client.query(
      `INSERT INTO sync_runs (
         started_at, generated_at, status, duration_ms, object_count,
         published_catalogue_count, new_objects, updated_elements,
         failed_groups, degraded_groups, completeness, by_type
       ) VALUES ($1, $2, 'ok', 1200, $3, 4, $4, 0, '[]'::jsonb, '[]'::jsonb, $6::jsonb, $5::jsonb)
       RETURNING id`,
      [
        generatedAt,
        generatedAt,
        objectCount,
        objectCount,
        JSON.stringify(byType),
        completeness ? JSON.stringify(completeness) : null,
      ],
    );
    return Number(result.rows[0].id);
  }

  await insertRun(previousFetchedAt, 3);
  const latestRunId = await insertRun(fetchedAt, 4, latestCompleteness);

  const columns = [
    "norad_id", "name", "name_key", "international_designator", "object_type",
    "source_object_type", "owner_name", "launch_date", "launch_site", "ops_status",
    "source_ops_status", "decay_date", "elements", "derived", "tle", "sources",
    "updated_at", "element_epoch", "element_set_no", "mean_altitude_km",
    "inclination", "period_minutes", "apogee_km", "perigee_km", "orbit_class",
    "has_elements", "record_hash",
  ];
  for (const item of objects) {
    const values = [
      item.noradId, item.name, item.nameKey, item.internationalDesignator, item.objectType,
      item.sourceObjectType, item.ownerName, item.launchDate, item.launchSite, item.opsStatus,
      item.sourceOpsStatus, item.decayDate, JSON.stringify(item.elements), JSON.stringify(item.derived),
      item.tle, item.sources, item.updatedAt, item.elementEpoch, item.elementSetNo,
      item.meanAltitudeKm, item.inclination, item.periodMinutes, item.apogeeKm, item.perigeeKm,
      item.orbitClass, item.hasElements, item.recordHash,
    ];
    const markers = values.map((_, index) => `$${index + 1}`).join(", ");
    await client.query(`INSERT INTO orbital_objects (${columns.join(", ")}) VALUES (${markers})`, values);
  }

  await client.query(
    `INSERT INTO catalogue_state (singleton, sync_run_id, generated_at, published_catalogue_count)
     VALUES (true, $1, $2, 4)`,
    [latestRunId, fetchedAt],
  );

  await client.query(
    `INSERT INTO provider_runs (
       sync_run_id, name, status, records, fetched_at, provider_epoch, error, cached,
       failure_kind, http_status, downloaded, validated, rejected, duplicates,
       expected, cache_age_ms, note
     )
     VALUES
       ($1, 'CelesTrak SATCAT', 'ok', 4, $2, NULL, NULL, false, 'none', 200, 4, 4, 0, 0, NULL, NULL, NULL),
       ($1, 'CelesTrak GP · active', 'ok', 4, $2, $3, NULL, false, 'none', 200, 4, 4, 0, 0, 4, 0, NULL),
       ($1, 'CelesTrak GP · stations', 'not-verified', 0, $2, NULL, NULL, true, 'covered', NULL, 0, 0, 0, 0, NULL, NULL,
        'Covered by CelesTrak GP · active; not downloaded to avoid a redundant CelesTrak request.')`,
    [latestRunId, fetchedAt, epoch],
  );

  await client.query(
    `INSERT INTO catalogue_changes (sync_run_id, norad_id, name, kind, at, detail)
     VALUES
       ($1, 60004, 'E2E UNKNOWN', 'new', $2, 'Fixture change event'),
       ($1, 60003, 'E2E DEBRIS', 'elements-updated', $2, 'Fixture element update')`,
    [latestRunId, fetchedAt],
  );

  await client.query(
    `INSERT INTO provider_cache (key, fetched_at, payload)
     VALUES ('e2e-fixture', $1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET fetched_at = EXCLUDED.fetched_at, payload = EXCLUDED.payload`,
    [fetchedAt, JSON.stringify({ fixture: true })],
  );

  await client.query("COMMIT");
  console.log(`Seeded ${objects.length} E2E objects in schema ${schema}`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
