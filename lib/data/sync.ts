import { CONFIG, GP_GROUPS } from "@/lib/config";
import { ProviderUnavailableError } from "@/lib/data/errors";
import { hashOrbitalObject } from "@/lib/data/hash";
import { normalizeCatalogue } from "@/lib/data/normalize";
import { getCatalogueRepository } from "@/lib/data/repositories";
import type { SyncBaseline, SyncBaselineObject } from "@/lib/data/repositories/types";
import { withSyncLock } from "@/lib/data/sync-lock";
import { fetchGpGroup, fetchSatcat, type SatcatRecord } from "@/lib/providers/celestrak-client";
import type { GpRecord } from "@/lib/providers/schema";
import type { CatalogChange, OrbitalObject, ProviderRun } from "@/lib/types";

export interface SyncResult {
  startedAt: string;
  generatedAt: string;
  durationMs: number;
  objectCount: number;
  newObjects: number;
  updatedElements: number;
  failedGroups: string[];
  providers: ProviderRun[];
  status: "ok" | "degraded";
  syncRunId: number;
}

interface ChangeComputation {
  objectsToUpsert: OrbitalObject[];
  removedNoradIds: number[];
  changes: CatalogChange[];
  newObjects: number;
  updatedElements: number;
}

function friendlyError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 200) : "Unknown error";
}

function appendChange(changes: CatalogChange[], change: CatalogChange): void {
  if (changes.length < 500) changes.push(change);
}

function computeChanges(
  baseline: SyncBaseline | null,
  afterObjects: OrbitalObject[],
  at: string,
): ChangeComputation {
  // The first successful sync establishes a baseline and emits no difference events.
  if (!baseline) {
    return { objectsToUpsert: afterObjects, removedNoradIds: [], changes: [], newObjects: 0, updatedElements: 0 };
  }

  const previous = new Map<number, SyncBaselineObject>(
    baseline.objects.map((object) => [object.noradId, object]),
  );
  const currentIds = new Set(afterObjects.map((object) => object.noradId));
  const objectsToUpsert: OrbitalObject[] = [];
  const removedNoradIds: number[] = [];
  const changes: CatalogChange[] = [];
  let newObjects = 0;
  let updatedElements = 0;

  for (const object of afterObjects) {
    const prior = previous.get(object.noradId);
    const hash = hashOrbitalObject(object);
    const epochChanged = prior?.elementEpoch !== (object.elements?.epoch ?? null);
    const setChanged = prior?.elementSetNo !== (object.elements?.elementSetNo ?? null);

    if (!prior) {
      newObjects++;
      objectsToUpsert.push(object);
      appendChange(changes, {
        noradId: object.noradId,
        name: object.name,
        kind: "new",
        at,
        detail: "New NORAD identifier present in synchronized GP data",
      });
      continue;
    }

    if (prior.recordHash === hash) continue;

    objectsToUpsert.push(object);
    if (epochChanged || setChanged) {
      updatedElements++;
      appendChange(changes, {
        noradId: object.noradId,
        name: object.name,
        kind: "elements-updated",
        at,
        detail: "A newer GP element epoch or element set was published",
      });
    }
  }

  for (const prior of baseline.objects) {
    if (!currentIds.has(prior.noradId) && !prior.decayDate) {
      removedNoradIds.push(prior.noradId);
      appendChange(changes, {
        noradId: prior.noradId,
        name: prior.name,
        kind: "decayed",
        at,
        detail: "Object no longer present in synchronized GP groups (not proof of decay)",
      });
    }
  }

  return { objectsToUpsert, removedNoradIds, changes, newObjects, updatedElements };
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    }),
  );
  return results;
}

export async function synchronizeCatalogue(): Promise<SyncResult> {
  return withSyncLock(async () => {
    const startedAt = new Date().toISOString();
    const repository = getCatalogueRepository();
    const baseline = await repository.getSyncBaseline();
    const providers: ProviderRun[] = [];
    const gpEntries: Array<{ record: GpRecord; group: string; fetchedAt: string }> = [];
    let satcat: SatcatRecord[] | null = null;

    try {
      const result = await fetchSatcat();
      satcat = result.data;
      providers.push({
        name: "CelesTrak SATCAT",
        status: result.error ? "stale" : "ok",
        records: satcat.length,
        fetchedAt: result.fetchedAt,
        providerEpoch: null,
        error: result.error,
        cached: result.cached,
      });
    } catch (error) {
      providers.push({
        name: "CelesTrak SATCAT",
        status: "failed",
        records: 0,
        fetchedAt: startedAt,
        providerEpoch: null,
        error: friendlyError(error),
        cached: false,
      });
    }

    const gpResults = await mapWithConcurrency(GP_GROUPS, CONFIG.provider.concurrency, async (group) => {
      try {
        const result = await fetchGpGroup(group);
        for (const record of result.data.records) {
          gpEntries.push({ record, group, fetchedAt: result.fetchedAt });
        }
        const epochs = result.data.records
          .map((record) => Date.parse(`${record.EPOCH}Z`))
          .filter((value) => Number.isFinite(value));
        return {
          name: `CelesTrak GP · ${group}`,
          status: result.error ? ("stale" as const) : ("ok" as const),
          records: result.data.records.length,
          fetchedAt: result.fetchedAt,
          providerEpoch: epochs.length ? new Date(Math.max(...epochs)).toISOString() : null,
          error: result.error
            ? `${result.error}${result.data.rejected ? `; ${result.data.rejected} invalid records skipped` : ""}`
            : result.data.rejected
              ? `${result.data.rejected} invalid records skipped`
              : null,
          cached: result.cached,
        };
      } catch (error) {
        return {
          name: `CelesTrak GP · ${group}`,
          status: "failed" as const,
          records: 0,
          fetchedAt: startedAt,
          providerEpoch: null,
          error: friendlyError(error),
          cached: false,
        };
      }
    });
    providers.push(...gpResults);

    const generatedAt = new Date().toISOString();
    if (gpEntries.length === 0) {
      await repository.recordDegradedRun({
        startedAt,
        generatedAt,
        durationMs: Date.parse(generatedAt) - Date.parse(startedAt),
        providers,
        failedGroups: providers.filter((provider) => provider.status === "failed").map((provider) => provider.name),
      });
      throw new ProviderUnavailableError(
        "No orbital elements could be synchronized. All CelesTrak GP groups failed; the previous catalogue was preserved.",
      );
    }

    const objects = normalizeCatalogue(gpEntries, satcat);
    const { objectsToUpsert, removedNoradIds, changes, newObjects, updatedElements } = computeChanges(
      baseline,
      objects,
      generatedAt,
    );
    const publishedCatalogueCount = satcat
      ? satcat.filter((record) => !record.DECAY_DATE).length
      : (baseline?.publishedCatalogueCount ?? null);
    const byType = objects.reduce<Record<string, number>>((accumulator, object) => {
      accumulator[object.objectType] = (accumulator[object.objectType] ?? 0) + 1;
      return accumulator;
    }, {});
    const failedGroups = providers.filter((provider) => provider.status === "failed").map((provider) => provider.name);
    const status = providers.some((provider) => provider.status !== "ok") ? "degraded" : "ok";
    const durationMs = Date.parse(generatedAt) - Date.parse(startedAt);

    const syncRunId = await repository.writeSnapshot(
      {
        generatedAt,
        publishedCatalogueCount,
        objectsToUpsert,
        removedNoradIds,
        providers,
        changes,
      },
      { startedAt, durationMs, status, newObjects, updatedElements, failedGroups, byType },
    );

    return {
      startedAt,
      generatedAt,
      durationMs,
      objectCount: objects.length,
      newObjects,
      updatedElements,
      failedGroups,
      providers,
      status,
      syncRunId,
    };
  });
}
