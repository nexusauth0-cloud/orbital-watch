import { GP_GROUPS } from "@/lib/config";
import { fetchGpGroup, fetchSatcat, type SatcatRecord } from "@/lib/providers/celestrak-client";
import type { GpRecord } from "@/lib/providers/schema";
import { normalizeCatalogue } from "@/lib/data/normalize";
import { appendHistory, readSnapshot, withSyncLock, writeSnapshot } from "@/lib/data/store";
import type { CatalogChange, CatalogSnapshot, ProviderRun } from "@/lib/types";

export interface SyncResult {
  snapshot: CatalogSnapshot;
  startedAt: string;
  durationMs: number;
  newObjects: number;
  updatedElements: number;
  failedGroups: string[];
}

function friendlyError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 200) : "Unknown error";
}

function computeChanges(
  before: CatalogSnapshot | null,
  afterObjects: CatalogSnapshot["objects"],
  at: string,
): { changes: CatalogChange[]; newObjects: number; updatedElements: number } {
  if (!before) return { changes: [], newObjects: 0, updatedElements: 0 };
  const previous = new Map(before.objects.map((object) => [object.noradId, object]));
  const currentIds = new Set(afterObjects.map((object) => object.noradId));
  const changes: CatalogChange[] = [];
  let newObjects = 0;
  let updatedElements = 0;
  for (const object of afterObjects) {
    const prior = previous.get(object.noradId);
    if (!prior) {
      newObjects++;
      if (changes.length < 500) {
        changes.push({
          noradId: object.noradId,
          name: object.name,
          kind: "new",
          at,
          detail: "New NORAD identifier present in synchronized GP data",
        });
      }
      continue;
    }
    const epochChanged = prior.elements?.epoch !== object.elements?.epoch;
    const setChanged = prior.elements?.elementSetNo !== object.elements?.elementSetNo;
    if (epochChanged || setChanged) {
      updatedElements++;
      if (changes.length < 500) {
        changes.push({
          noradId: object.noradId,
          name: object.name,
          kind: "elements-updated",
          at,
          detail: "A newer GP element epoch or element set was published",
        });
      }
    }
  }
  for (const prior of before.objects) {
    if (!currentIds.has(prior.noradId) && !prior.decayDate) {
      if (changes.length < 500) {
        changes.push({
          noradId: prior.noradId,
          name: prior.name,
          kind: "decayed",
          at,
          detail: "Object no longer present in synchronized GP groups (not proof of decay)",
        });
      }
    }
  }
  return { changes, newObjects, updatedElements };
}

export async function synchronizeCatalogue(): Promise<SyncResult> {
  return withSyncLock(async () => {
    const startedAt = new Date().toISOString();
    const before = await readSnapshot();
    const providers: ProviderRun[] = [];
    const gpEntries: Array<{ record: GpRecord; group: string; fetchedAt: string }> = [];
    let satcat: SatcatRecord[] | null = null;

    try {
      const satcatResult = await fetchSatcat();
      satcat = satcatResult.data;
      providers.push({
        name: "CelesTrak SATCAT",
        status: satcatResult.error ? "stale" : "ok",
        records: satcat.length,
        fetchedAt: satcatResult.fetchedAt,
        providerEpoch: null,
        error: satcatResult.error,
        cached: satcatResult.cached,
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

    for (const group of GP_GROUPS) {
      try {
        const result = await fetchGpGroup(group);
        for (const record of result.data.records) {
          gpEntries.push({ record, group, fetchedAt: result.fetchedAt });
        }
        const epochs = result.data.records
          .map((record) => Date.parse(`${record.EPOCH}Z`))
          .filter((value) => Number.isFinite(value));
        providers.push({
          name: `CelesTrak GP · ${group}`,
          status: result.error ? "stale" : "ok",
          records: result.data.records.length,
          fetchedAt: result.fetchedAt,
          providerEpoch: epochs.length ? new Date(Math.max(...epochs)).toISOString() : null,
          error: result.error
            ? `${result.error}${result.data.rejected ? `; ${result.data.rejected} invalid records skipped` : ""}`
            : result.data.rejected
              ? `${result.data.rejected} invalid records skipped`
              : null,
          cached: result.cached,
        });
      } catch (error) {
        providers.push({
          name: `CelesTrak GP · ${group}`,
          status: "failed",
          records: 0,
          fetchedAt: startedAt,
          providerEpoch: null,
          error: friendlyError(error),
          cached: false,
        });
      }
    }

    if (gpEntries.length === 0) {
      throw new Error(
        "No orbital elements could be synchronized. All CelesTrak GP groups failed; the previous catalogue was preserved.",
      );
    }

    const generatedAt = new Date().toISOString();
    const objects = normalizeCatalogue(gpEntries, satcat);
    const { changes, newObjects, updatedElements } = computeChanges(before, objects, generatedAt);
    const publishedCatalogueCount = satcat
      ? satcat.filter((record) => !record.DECAY_DATE).length
      : before?.publishedCatalogueCount ?? null;

    const snapshot: CatalogSnapshot = {
      version: 1,
      generatedAt,
      objects,
      providers,
      publishedCatalogueCount,
      changes: changes.slice(0, 500),
    };

    await writeSnapshot(snapshot);
    await appendHistory({
      at: generatedAt,
      publishedCatalogueCount,
      objectsWithElements: objects.length,
      byType: objects.reduce<Record<string, number>>((acc, object) => {
        acc[object.objectType] = (acc[object.objectType] ?? 0) + 1;
        return acc;
      }, {}),
    });

    return {
      snapshot,
      startedAt,
      durationMs: Date.parse(generatedAt) - Date.parse(startedAt),
      newObjects,
      updatedElements,
      failedGroups: providers.filter((provider) => provider.status === "failed").map((p) => p.name),
    };
  });
}
