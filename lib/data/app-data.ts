import { CONFIG } from "@/lib/config";
import { computeAnalytics, computeStats } from "@/lib/data/stats";
import { getCatalogueRepository } from "@/lib/data/repositories";
import type {
  CatalogAnalytics,
  HistoryPoint,
  ObjectSummary,
  SyncRunSummary,
} from "@/lib/data/repositories/types";
import type { CatalogChange, CatalogStats, OrbitalObject, ProviderRun } from "@/lib/types";

export interface DataLoad<T> {
  data: T;
  error: string | null;
}

const READ_ERROR = "Database unavailable. Live catalogue values cannot be displayed right now.";

function failure(): string {
  return READ_ERROR;
}

function emptyStats(): CatalogStats {
  return computeStats(null);
}

function emptyAnalytics(): CatalogAnalytics {
  return computeAnalytics(null);
}

export async function loadOverviewData(): Promise<
  DataLoad<{
    stats: CatalogStats;
    analytics: CatalogAnalytics;
    history: HistoryPoint[];
    changes: CatalogChange[];
    providers: ProviderRun[];
    globeObjects: ObjectSummary[];
    hasSnapshot: boolean;
  }>
> {
  try {
    const repository = getCatalogueRepository();
    const [stats, analytics, history, changes, providers, globeObjects, state] = await Promise.all([
      repository.getStats(),
      repository.getAnalytics(),
      repository.getHistory(24),
      repository.getChanges(6),
      repository.getProviderRuns(),
      repository.getSummaries(CONFIG.globeSummaryLimit),
      repository.getCurrentState(),
    ]);
    return {
      data: { stats, analytics, history, changes, providers, globeObjects, hasSnapshot: state !== null },
      error: null,
    };
  } catch {
    return {
      data: {
        stats: emptyStats(),
        analytics: emptyAnalytics(),
        history: [],
        changes: [],
        providers: [],
        globeObjects: [],
        hasSnapshot: false,
      },
      error: failure(),
    };
  }
}

export async function loadCataloguePageData(): Promise<DataLoad<CatalogStats>> {
  try {
    return { data: await getCatalogueRepository().getStats(), error: null };
  } catch {
    return { data: emptyStats(), error: failure() };
  }
}

export async function loadObjectDetail(
  noradId: number,
): Promise<DataLoad<{ object: OrbitalObject | null; generatedAt: string | null }>> {
  try {
    const repository = getCatalogueRepository();
    const [object, state] = await Promise.all([repository.getObject(noradId), repository.getCurrentState()]);
    return { data: { object, generatedAt: state?.generatedAt ?? null }, error: null };
  } catch {
    return { data: { object: null, generatedAt: null }, error: failure() };
  }
}

export async function loadTrackerData(
  focusId: number | null,
): Promise<DataLoad<{ objects: ObjectSummary[]; syncedAt: string | null }>> {
  try {
    const repository = getCatalogueRepository();
    const [objects, state] = await Promise.all([
      repository.getSummaries(CONFIG.trackerSummaryLimit),
      repository.getCurrentState(),
    ]);
    if (focusId !== null && !objects.some((object) => object.noradId === focusId)) {
      const focused = await repository.getObject(focusId);
      if (focused) {
        objects.unshift({
          noradId: focused.noradId,
          name: focused.name,
          objectType: focused.objectType,
          meanAltitudeKm: focused.derived?.meanAltitudeKm ?? null,
          epoch: focused.elements?.epoch ?? null,
        });
      }
    }
    return { data: { objects, syncedAt: state?.generatedAt ?? null }, error: null };
  } catch {
    return { data: { objects: [], syncedAt: null }, error: failure() };
  }
}

export async function loadSettingsData(): Promise<
  DataLoad<{
    providers: ProviderRun[];
    stats: CatalogStats;
    syncedAt: string | null;
    syncRuns: SyncRunSummary[];
  }>
> {
  try {
    const repository = getCatalogueRepository();
    const [providers, stats, state, syncRuns] = await Promise.all([
      repository.getProviderRuns(),
      repository.getStats(),
      repository.getCurrentState(),
      repository.getSyncRuns(8),
    ]);
    return {
      data: { providers, stats, syncedAt: state?.generatedAt ?? null, syncRuns },
      error: null,
    };
  } catch {
    return {
      data: { providers: [], stats: emptyStats(), syncedAt: null, syncRuns: [] },
      error: failure(),
    };
  }
}

export async function loadEventsData(): Promise<
  DataLoad<{ changes: CatalogChange[]; history: HistoryPoint[] }>
> {
  try {
    const repository = getCatalogueRepository();
    const [changes, history] = await Promise.all([repository.getChanges(500), repository.getHistory(100)]);
    return { data: { changes, history: [...history].reverse() }, error: null };
  } catch {
    return { data: { changes: [], history: [] }, error: failure() };
  }
}

export async function loadAnalyticsData(): Promise<
  DataLoad<{
    analytics: CatalogAnalytics;
    stats: CatalogStats;
    history: HistoryPoint[];
  }>
> {
  try {
    const repository = getCatalogueRepository();
    const [analytics, stats, history] = await Promise.all([
      repository.getAnalytics(),
      repository.getStats(),
      repository.getHistory(24),
    ]);
    return { data: { analytics, stats, history }, error: null };
  } catch {
    return { data: { analytics: emptyAnalytics(), stats: emptyStats(), history: [] }, error: failure() };
  }
}

export async function loadShellLastSync(): Promise<string | null> {
  try {
    return await getCatalogueRepository().getLastSyncAt();
  } catch {
    return null;
  }
}

export async function loadPositionObjects(ids: readonly number[]): Promise<OrbitalObject[]> {
  return getCatalogueRepository().getObjectsByIds(ids);
}

export async function loadPropagationObjects(): Promise<OrbitalObject[]> {
  return getCatalogueRepository().getPropagationObjects(CONFIG.conjunctionScreenLimit);
}
