import type {
  CatalogChange,
  CatalogStats,
  OrbitalObject,
  ProviderRun,
  SyncCompleteness,
} from "@/lib/types";
import type { CatalogQuery } from "@/lib/data/queries";

export interface HistoryPoint {
  at: string;
  publishedCatalogueCount: number | null;
  /** Legacy alias for the stored catalogue size. */
  objectsWithElements: number;
  catalogueSize: number;
  byType: Record<string, number>;
}

export interface Distribution {
  label: string;
  value: number;
}

export interface CatalogAnalytics {
  byType: Distribution[];
  byOrbitClass: Distribution[];
  byOwner: Distribution[];
  byAltitudeBand: Distribution[];
  byInclinationBand: Distribution[];
  missingElements: number;
}

export interface ObjectSummary {
  noradId: number;
  name: string;
  objectType: OrbitalObject["objectType"];
  meanAltitudeKm: number | null;
  epoch: string | null;
}

export interface CatalogPage {
  items: OrbitalObject[];
  total: number;
  page: number;
  limit: number;
}

export interface CurrentState {
  generatedAt: string;
  publishedCatalogueCount: number | null;
  syncRunId: number;
}

/** Compact prior metadata used only when a provider record lacks its own metadata. */
export interface BaselineMetadata {
  noradId: number;
  name: string;
  internationalDesignator: string | null;
  objectType: OrbitalObject["objectType"];
  sourceObjectType: string | null;
  owner: string | null;
  launchDate: string | null;
  launchSite: string | null;
  opsStatus: OrbitalObject["opsStatus"];
  sourceOpsStatus: string | null;
  decayDate: string | null;
}

export interface SyncCandidate {
  noradId: number;
  recordHash: string;
  elementEpoch: string | null;
  elementSetNo: number | null;
}

export interface SyncDiff {
  newIds: number[];
  updatedIds: number[];
  updatedElementIds: number[];
  unchangedCount: number;
  olderSkippedCount: number;
  removalSkippedCount: number;
  removals: Array<{ noradId: number; name: string }>;
}

export interface WriteSnapshotMeta {
  startedAt: string;
  durationMs: number;
  status: "ok" | "degraded";
  newObjects: number;
  updatedElements: number;
  failedGroups: string[];
  degradedGroups: string[];
  completeness: SyncCompleteness;
}

export interface WriteSnapshotResult {
  syncRunId: number;
  objectCount: number;
}

export interface SyncRunSummary {
  id: number;
  startedAt: string;
  generatedAt: string;
  status: "ok" | "degraded";
  durationMs: number;
  objectCount: number;
  publishedCatalogueCount: number | null;
  newObjects: number;
  updatedElements: number;
  failedGroups: string[];
  degradedGroups: string[];
  completeness: SyncCompleteness | null;
}

export interface WriteSnapshotInput {
  generatedAt: string;
  publishedCatalogueCount: number | null;
  objectsToUpsert: OrbitalObject[];
  removedNoradIds: number[];
  providers: ProviderRun[];
  changes: CatalogChange[];
}

export interface DegradedRunInput {
  startedAt: string;
  generatedAt: string;
  durationMs: number;
  providers: ProviderRun[];
  failedGroups: string[];
  degradedGroups: string[];
  completeness: SyncCompleteness;
}

export interface ProviderCacheEntry<T> {
  data: T;
  fetchedAt: string;
}

export interface ProviderCacheMetadata {
  fetchedAt: string;
  /** Number of records in the cached payload, when it can be computed cheaply. */
  records: number | null;
}

export interface CatalogueRepository {
  getCurrentState(): Promise<CurrentState | null>;
  getLastSyncAt(): Promise<string | null>;
  getStats(): Promise<CatalogStats>;
  getAnalytics(): Promise<CatalogAnalytics>;
  getHistory(limit: number): Promise<HistoryPoint[]>;
  getSyncRuns(limit: number): Promise<SyncRunSummary[]>;
  getChanges(limit: number): Promise<CatalogChange[]>;
  getProviderRuns(): Promise<ProviderRun[]>;
  getObject(noradId: number): Promise<OrbitalObject | null>;
  getObjectsByIds(ids: readonly number[]): Promise<OrbitalObject[]>;
  getSummaries(limit: number): Promise<ObjectSummary[]>;
  getPropagationObjects(limit: number): Promise<OrbitalObject[]>;
  /** Metadata for records that need to inherit prior values; never returns element payloads. */
  getBaselineMetadata(ids: readonly number[]): Promise<BaselineMetadata[]>;
  /** Server-side diff that avoids transferring the previous catalogue to the client. */
  compareSyncBaseline(
    candidates: readonly SyncCandidate[],
    satcatSafe: boolean,
    trustedSources: readonly string[],
  ): Promise<SyncDiff>;
  queryCatalog(query: CatalogQuery): Promise<CatalogPage>;
  writeSnapshot(input: WriteSnapshotInput, meta: WriteSnapshotMeta): Promise<WriteSnapshotResult>;
  recordDegradedRun(input: DegradedRunInput): Promise<void>;
}

export interface ProviderCacheRepository {
  get<T>(key: string): Promise<ProviderCacheEntry<T> | null>;
  /** Cheap freshness and record-count probe that avoids transferring the payload. */
  getMetadata(key: string): Promise<ProviderCacheMetadata | null>;
  set<T>(key: string, data: T, fetchedAt: string): Promise<void>;
}

export interface SyncLockRepository {
  acquire(name: string, ttlMs: number): Promise<string | null>;
  release(name: string, token: string): Promise<void>;
  isHeld(name: string): Promise<boolean>;
}
