/** Core domain model for ORBITAL WATCH. All values are sourced from providers or derived from them. */

export type ObjectType = "PAYLOAD" | "ROCKET_BODY" | "DEBRIS" | "UNKNOWN";

export type OrbitClass = "LEO" | "MEO" | "GEO" | "HEO" | "OTHER";

export type OpsStatus =
  | "OPERATIONAL"
  | "NONOPERATIONAL"
  | "PARTIALLY_OPERATIONAL"
  | "BACKUP"
  | "SPARE"
  | "EXTENDED_MISSION"
  | "DECAYED"
  | "UNKNOWN";

export interface OrbitalElements {
  /** ISO-8601 UTC timestamp of the GP/TLE element epoch. */
  epoch: string;
  meanMotion: number;
  eccentricity: number;
  inclination: number;
  raan: number;
  argPerigee: number;
  meanAnomaly: number;
  bstar: number;
  meanMotionDot: number;
  meanMotionDdot: number;
  ephemerisType: number;
  classificationType: string;
  elementSetNo: number | null;
  revAtEpoch: number | null;
}

export interface DerivedOrbit {
  semiMajorAxisKm: number;
  apogeeKm: number;
  perigeeKm: number;
  meanAltitudeKm: number;
  periodMinutes: number;
  /** Circular-equivalent velocity at the semi-major axis (two-body estimate). */
  meanVelocityKmS: number;
  orbitClass: OrbitClass;
}

export interface OrbitalObject {
  noradId: number;
  internationalDesignator: string | null;
  name: string;
  objectType: ObjectType;
  /** Original provider classification string, retained for auditability. */
  sourceObjectType: string | null;
  owner: string | null;
  launchDate: string | null;
  launchSite: string | null;
  opsStatus: OpsStatus;
  sourceOpsStatus: string | null;
  decayDate: string | null;
  elements: OrbitalElements | null;
  tle: [string, string] | null;
  derived: DerivedOrbit | null;
  /** Provider group names from which this record was obtained. */
  sources: string[];
  /** Time this normalized record was produced. */
  updatedAt: string;
}

export type ProviderStatus = "ok" | "stale" | "failed" | "incomplete" | "not-verified";

export type ProviderFailureKind =
  | "none"
  | "not-modified"
  | "rate-limited"
  | "http-error"
  | "timeout"
  | "network"
  | "truncated-response"
  | "invalid-payload"
  | "incomplete-payload"
  | "covered"
  | "budget";

export interface ProviderRun {
  name: string;
  status: ProviderStatus;
  records: number;
  fetchedAt: string;
  /** Age of the underlying provider data, when the provider reports it. */
  providerEpoch: string | null;
  error: string | null;
  cached: boolean;
  failureKind: ProviderFailureKind;
  httpStatus: number | null;
  /** Records downloaded and parsed, before validation. */
  downloaded: number;
  /** Records accepted by the schema. */
  validated: number;
  /** Records rejected by the schema or deduplication. */
  rejected: number;
  /** Duplicate NORAD identifiers inside one provider response. */
  duplicates: number;
  /** Number of records in the previous cached copy, when available. */
  expected: number | null;
  cacheAgeMs: number | null;
  /** Human-readable context that is not an error (for example, coverage). */
  note: string | null;
}

export interface SyncCompleteness {
  groupsExpected: number;
  groupsAttempted: number;
  groupsSuccessful: number;
  groupsFailed: number;
  groupsStale: number;
  groupsIncomplete: number;
  groupsNotVerified: number;
  /** Groups intentionally not downloaded because a primary group covers them. */
  groupsCovered: number;
  recordsDownloaded: number;
  recordsCached: number;
  recordsValidated: number;
  recordsInvalid: number;
  recordsDuplicate: number;
  recordsInserted: number;
  recordsUpdated: number;
  recordsUnchanged: number;
  recordsOlderSkipped: number;
  recordsRemoved: number;
  recordsRemovalSkipped: number;
  finalCatalogueSize: number;
}

export interface CatalogChange {
  noradId: number;
  name: string;
  kind: "new" | "elements-updated" | "decayed";
  at: string;
  detail: string | null;
}

export interface CatalogSnapshot {
  version: 1;
  generatedAt: string;
  objects: OrbitalObject[];
  providers: ProviderRun[];
  /** Full published catalogue size, including objects without available GP elements. */
  publishedCatalogueCount: number | null;
  changes: CatalogChange[];
}

export interface CatalogStats {
  totalObjects: number;
  cataloguedDebris: number;
  activePayloads: number;
  rocketBodies: number;
  otherObjects: number;
  withOrbitalData: number;
  publishedCatalogueCount: number | null;
  lastSync: string | null;
  oldestElementEpoch: string | null;
  newestElementEpoch: string | null;
}

export interface BatchPosition {
  noradId: number;
  x: number;
  y: number;
  z: number;
  latitude: number;
  longitude: number;
  altitudeKm: number;
  velocityKmS: number;
}

export interface BatchPositionResult {
  time: string;
  positions: BatchPosition[];
  errors: Array<{ noradId: number; reason: string }>;
  computed: number;
}
