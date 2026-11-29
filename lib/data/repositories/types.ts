import type {
  CatalogChange,
  CatalogStats,
  OrbitalObject,
  ProviderRun,
} from "@/lib/types";
import type { CatalogQuery } from "@/lib/data/queries";

export interface HistoryPoint {
  at: string;
  publishedCatalogueCount: number | null;
  objectsWithElements: number;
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

export interface SyncBaselineObject {
  noradId: number;
  name: string;
  recordHash: string;
  elementEpoch: string | null;
  elementSetNo: number | null;
  decayDate: string | null;
}

export interface SyncBaseline {
  generatedAt: string;
  publishedCatalogueCount: number | null;
  objects: SyncBaselineObject[];
}

export interface WriteSnapshotMeta {
  startedAt: string;
  durationMs: number;
  status: "ok" | "degraded";
  newObjects: number;
  updatedElements: number;
  failedGroups: string[];
  byType: Record<string, number>;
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
}

export interface ProviderCacheEntry<T> {
  data: T;
  fetchedAt: string;
}

export interface CatalogueRepository {
  getCurrentState(): Promise<CurrentState | null>;
  getLastSyncAt(): Promise<string | null>;
  getStats(): Promise<CatalogStats>;
  getAnalytics(): Promise<CatalogAnalytics>;
  getHistory(limit: number): Promise<HistoryPoint[]>;
  getChanges(limit: number): Promise<CatalogChange[]>;
  getProviderRuns(): Promise<ProviderRun[]>;
  getObject(noradId: number): Promise<OrbitalObject | null>;
  getObjectsByIds(ids: readonly number[]): Promise<OrbitalObject[]>;
  getSummaries(limit: number): Promise<ObjectSummary[]>;
  getPropagationObjects(limit: number): Promise<OrbitalObject[]>;
  getSyncBaseline(): Promise<SyncBaseline | null>;
  queryCatalog(query: CatalogQuery): Promise<CatalogPage>;
  writeSnapshot(input: WriteSnapshotInput, meta: WriteSnapshotMeta): Promise<number>;
  recordDegradedRun(input: DegradedRunInput): Promise<void>;
}

export interface ProviderCacheRepository {
  get<T>(key: string): Promise<ProviderCacheEntry<T> | null>;
  set<T>(key: string, data: T, fetchedAt: string): Promise<void>;
}

export interface SyncLockRepository {
  acquire(name: string, ttlMs: number): Promise<string | null>;
  release(name: string, token: string): Promise<void>;
  isHeld(name: string): Promise<boolean>;
}
