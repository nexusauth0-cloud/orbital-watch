import { CONFIG, COVERED_GP_GROUPS, GP_GROUP_COVERAGE, GP_GROUPS, PRIMARY_GP_GROUPS } from "@/lib/config";
import { ProviderUnavailableError } from "@/lib/data/errors";
import { hashOrbitalObject } from "@/lib/data/hash";
import { normalizeCatalogue } from "@/lib/data/normalize";
import { getCatalogueRepository } from "@/lib/data/repositories";
import type {
  BaselineMetadata,
  SyncCandidate,
  SyncDiff,
  WriteSnapshotResult,
} from "@/lib/data/repositories/types";
import { withSyncLock } from "@/lib/data/sync-lock";
import {
  classifyProviderFailure,
  fetchGpGroup,
  fetchSatcat,
  providerErrorMessage,
  providerHttpStatus,
  ProviderNotModifiedError,
  type FetchResult,
  type GpPayload,
  type SatcatRecord,
} from "@/lib/providers/celestrak-client";
import type { GpRecord } from "@/lib/providers/schema";
import type {
  CatalogChange,
  OrbitalObject,
  ProviderRun,
  SyncCompleteness,
} from "@/lib/types";

export interface SyncResult {
  startedAt: string;
  generatedAt: string;
  durationMs: number;
  objectCount: number;
  newObjects: number;
  updatedElements: number;
  failedGroups: string[];
  degradedGroups: string[];
  providers: ProviderRun[];
  status: "ok" | "degraded";
  syncRunId: number;
  completeness: SyncCompleteness;
}

interface ChangeTotals {
  newObjects: number;
  updated: number;
  unchanged: number;
  olderSkipped: number;
  removed: number;
  removalSkipped: number;
}

interface GroupOutcome {
  run: ProviderRun;
  entries: Array<{ record: GpRecord; group: string; fetchedAt: string }>;
}

const GP_PREFIX = "CelesTrak GP · ";
const SATCAT_NAME = "CelesTrak SATCAT";
const ZERO_TOTALS: ChangeTotals = {
  newObjects: 0,
  updated: 0,
  unchanged: 0,
  olderSkipped: 0,
  removed: 0,
  removalSkipped: 0,
};

function friendlyError(error: unknown): string {
  return providerErrorMessage(error);
}

function gpName(group: string): string {
  return `${GP_PREFIX}${group}`;
}

function baseProviderRun(name: string, startedAt: string): ProviderRun {
  return {
    name,
    status: "failed",
    records: 0,
    fetchedAt: startedAt,
    providerEpoch: null,
    error: null,
    cached: false,
    failureKind: "none",
    httpStatus: null,
    downloaded: 0,
    validated: 0,
    rejected: 0,
    duplicates: 0,
    expected: null,
    cacheAgeMs: null,
    note: null,
  };
}

function providerEpoch(records: readonly GpRecord[]): string | null {
  let newest = Number.NEGATIVE_INFINITY;
  for (const record of records) {
    const value = Date.parse(`${record.EPOCH}Z`);
    if (Number.isFinite(value) && value > newest) newest = value;
  }
  return Number.isFinite(newest) ? new Date(newest).toISOString() : null;
}

function gpRun(name: string, result: FetchResult<GpPayload>, startedAt: string): ProviderRun {
  const status = result.error
    ? result.failureKind === "incomplete-payload"
      ? "incomplete"
      : "stale"
    : "ok";
  const payload = result.data;
  return {
    ...baseProviderRun(name, startedAt),
    status,
    records: payload.records.length,
    fetchedAt: result.fetchedAt,
    providerEpoch: providerEpoch(payload.records),
    error: result.error,
    cached: result.cached,
    failureKind: result.failureKind,
    httpStatus: result.httpStatus,
    downloaded: result.cached ? 0 : (payload.total ?? payload.records.length + payload.rejected),
    validated: payload.records.length,
    rejected: payload.rejected,
    duplicates: payload.duplicates ?? 0,
    expected: result.expected,
    cacheAgeMs: result.cacheAgeMs,
    note: result.note,
  };
}

function satcatRun(result: FetchResult<SatcatRecord[]>, startedAt: string): ProviderRun {
  const status = result.error
    ? result.failureKind === "incomplete-payload"
      ? "incomplete"
      : "stale"
    : "ok";
  return {
    ...baseProviderRun(SATCAT_NAME, startedAt),
    status,
    records: result.data.length,
    fetchedAt: result.fetchedAt,
    error: result.error,
    cached: result.cached,
    failureKind: result.failureKind,
    httpStatus: result.httpStatus,
    downloaded: result.cached ? 0 : result.data.length,
    validated: result.data.length,
    expected: result.expected,
    cacheAgeMs: result.cacheAgeMs,
    note: result.note,
  };
}

function notVerifiedRun(name: string, error: ProviderNotModifiedError, startedAt: string): ProviderRun {
  return {
    ...baseProviderRun(name, startedAt),
    status: "not-verified",
    error: friendlyError(error),
    failureKind: "not-modified",
    httpStatus: 403,
    note: "The provider reports no update, but no usable cached copy exists for this group.",
  };
}

function budgetRun(name: string, startedAt: string): ProviderRun {
  return {
    ...baseProviderRun(name, startedAt),
    status: "not-verified",
    failureKind: "budget",
    error: "Skipped because the synchronization budget was exhausted before this group was requested.",
    note: "The previous catalogue data for this group was preserved.",
  };
}

function coveredRun(group: string, startedAt: string): ProviderRun {
  return {
    ...baseProviderRun(gpName(group), startedAt),
    status: "not-verified",
    failureKind: "covered",
    note: `Covered by ${gpName("active")}; not downloaded to avoid a redundant CelesTrak request.`,
  };
}

function failedRun(name: string, error: unknown, startedAt: string): ProviderRun {
  return {
    ...baseProviderRun(name, startedAt),
    status: "failed",
    error: friendlyError(error),
    failureKind: classifyProviderFailure(error),
    httpStatus: providerHttpStatus(error),
  };
}

function failedNames(providers: readonly ProviderRun[]): string[] {
  return providers.filter((provider) => provider.status === "failed").map((provider) => provider.name);
}

function degradedNames(providers: readonly ProviderRun[]): string[] {
  return providers
    .filter((provider) => provider.status !== "ok" && provider.failureKind !== "covered")
    .map((provider) => provider.name);
}

function appendChange(changes: CatalogChange[], change: CatalogChange): void {
  if (changes.length < 500) changes.push(change);
}

function needsBaselineMetadata(object: OrbitalObject): boolean {
  return (
    object.objectType === "UNKNOWN" ||
    !object.internationalDesignator ||
    !object.owner ||
    !object.launchDate ||
    !object.launchSite ||
    !object.sourceObjectType ||
    !object.sourceOpsStatus ||
    object.opsStatus === "UNKNOWN"
  );
}

function mergeMissingMetadata(object: OrbitalObject, prior: BaselineMetadata | undefined): OrbitalObject {
  if (!prior) return object;
  return {
    ...object,
    internationalDesignator: object.internationalDesignator ?? prior.internationalDesignator,
    objectType: object.objectType === "UNKNOWN" ? prior.objectType : object.objectType,
    sourceObjectType: object.sourceObjectType ?? prior.sourceObjectType,
    owner: object.owner ?? prior.owner,
    launchDate: object.launchDate ?? prior.launchDate,
    launchSite: object.launchSite ?? prior.launchSite,
    opsStatus: object.opsStatus === "UNKNOWN" ? prior.opsStatus : object.opsStatus,
    sourceOpsStatus: object.sourceOpsStatus ?? prior.sourceOpsStatus,
    decayDate: object.decayDate ?? prior.decayDate,
  };
}

/**
 * Covered groups are authoritative through their primary group. Expand the
 * verified set before handing it to the database so removal safety matches the
 * previous application-level rule.
 */
function trustedSources(gpProviders: readonly ProviderRun[]): string[] {
  const verified = new Set(
    gpProviders
      .filter((provider) => provider.status === "ok")
      .map((provider) => provider.name.slice(GP_PREFIX.length)),
  );
  for (const [covered, primary] of Object.entries(GP_GROUP_COVERAGE)) {
    if (verified.has(primary)) verified.add(covered);
  }
  return [...verified];
}

function candidate(object: OrbitalObject): SyncCandidate {
  return {
    noradId: object.noradId,
    recordHash: hashOrbitalObject(object),
    elementEpoch: object.elements?.epoch ?? null,
    elementSetNo: object.elements?.elementSetNo ?? null,
  };
}

function applyDiff(
  objects: readonly OrbitalObject[],
  diff: SyncDiff,
  at: string,
  hasPreviousState: boolean,
): { objectsToUpsert: OrbitalObject[]; removedNoradIds: number[]; changes: CatalogChange[]; totals: ChangeTotals; updatedElements: number } {
  const actions = new Map<number, "new" | "updated">();
  for (const id of diff.newIds) actions.set(id, "new");
  for (const id of diff.updatedIds) if (!actions.has(id)) actions.set(id, "updated");
  const elementUpdates = new Set(diff.updatedElementIds);

  const objectsToUpsert: OrbitalObject[] = [];
  const changes: CatalogChange[] = [];
  for (const object of objects) {
    const action = actions.get(object.noradId);
    if (!action) continue;
    objectsToUpsert.push(object);
    if (action === "new") {
      // The first snapshot establishes a baseline and emits no difference events.
      if (hasPreviousState) {
        appendChange(changes, {
          noradId: object.noradId,
          name: object.name,
          kind: "new",
          at,
          detail: "New NORAD identifier present in synchronized GP data",
        });
      }
    } else if (elementUpdates.has(object.noradId)) {
      appendChange(changes, {
        noradId: object.noradId,
        name: object.name,
        kind: "elements-updated",
        at,
        detail: "A newer GP element epoch or element set was published",
      });
    }
  }

  const removedNoradIds: number[] = [];
  for (const removal of diff.removals) {
    removedNoradIds.push(removal.noradId);
    appendChange(changes, {
      noradId: removal.noradId,
      name: removal.name,
      kind: "decayed",
      at,
      detail: "Object no longer present in all synchronized GP groups (not proof of decay)",
    });
  }

  return {
    objectsToUpsert,
    removedNoradIds,
    changes,
    updatedElements: diff.updatedElementIds.length,
    totals: {
      newObjects: diff.newIds.length,
      updated: diff.updatedIds.length,
      unchanged: diff.unchangedCount,
      olderSkipped: diff.olderSkippedCount,
      removed: removedNoradIds.length,
      removalSkipped: diff.removalSkippedCount,
    },
  };
}

function buildCompleteness(
  providers: readonly ProviderRun[],
  totals: ChangeTotals,
  finalCatalogueSize: number,
): SyncCompleteness {
  const gpProviders = providers.filter((provider) => provider.name.startsWith(GP_PREFIX));
  const sum = (pick: (provider: ProviderRun) => number): number =>
    gpProviders.reduce((total, provider) => total + pick(provider), 0);
  return {
    groupsExpected: GP_GROUPS.length,
    groupsAttempted: gpProviders.filter((provider) => provider.failureKind !== "covered").length,
    groupsSuccessful: gpProviders.filter((provider) => provider.status === "ok").length,
    groupsFailed: gpProviders.filter((provider) => provider.status === "failed").length,
    groupsStale: gpProviders.filter((provider) => provider.status === "stale").length,
    groupsIncomplete: gpProviders.filter((provider) => provider.status === "incomplete").length,
    groupsNotVerified: gpProviders.filter(
      (provider) => provider.status === "not-verified" && provider.failureKind !== "covered",
    ).length,
    groupsCovered: gpProviders.filter((provider) => provider.failureKind === "covered").length,
    recordsDownloaded: sum((provider) => (provider.cached ? 0 : provider.downloaded)),
    recordsCached: sum((provider) => (provider.cached ? provider.validated : 0)),
    recordsValidated: sum((provider) => provider.validated),
    recordsInvalid: sum((provider) => provider.rejected),
    recordsDuplicate: sum((provider) => provider.duplicates),
    recordsInserted: totals.newObjects,
    recordsUpdated: totals.updated,
    recordsUnchanged: totals.unchanged,
    recordsOlderSkipped: totals.olderSkipped,
    recordsRemoved: totals.removed,
    recordsRemovalSkipped: totals.removalSkipped,
    finalCatalogueSize,
  };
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

async function fetchGroupSafe(group: string, startedAt: string, deadlineAt: number): Promise<GroupOutcome> {
  const name = gpName(group);
  if (Date.now() >= deadlineAt) return { run: budgetRun(name, startedAt), entries: [] };
  try {
    const result = await fetchGpGroup(group, { deadlineAt });
    return {
      run: gpRun(name, result, startedAt),
      entries: result.data.records.map((record) => ({ record, group, fetchedAt: result.fetchedAt })),
    };
  } catch (error) {
    if (error instanceof ProviderNotModifiedError) {
      return { run: notVerifiedRun(name, error, startedAt), entries: [] };
    }
    return { run: failedRun(name, error, startedAt), entries: [] };
  }
}

async function fetchSatcatSafe(
  startedAt: string,
  deadlineAt: number,
): Promise<{ run: ProviderRun; data: SatcatRecord[] | null }> {
  if (Date.now() >= deadlineAt) return { run: budgetRun(SATCAT_NAME, startedAt), data: null };
  try {
    const result = await fetchSatcat({ deadlineAt });
    return { run: satcatRun(result, startedAt), data: result.data };
  } catch (error) {
    if (error instanceof ProviderNotModifiedError) {
      return { run: notVerifiedRun(SATCAT_NAME, error, startedAt), data: null };
    }
    return { run: failedRun(SATCAT_NAME, error, startedAt), data: null };
  }
}

export async function synchronizeCatalogue(): Promise<SyncResult> {
  return withSyncLock(async () => {
    const startedAt = new Date().toISOString();
    const startedMs = Date.parse(startedAt);
    const deadlineAt = startedMs + CONFIG.provider.syncBudgetMs;
    const repository = getCatalogueRepository();

    const [satcatOutcome, primaryOutcomes] = await Promise.all([
      fetchSatcatSafe(startedAt, deadlineAt),
      mapWithConcurrency(PRIMARY_GP_GROUPS, CONFIG.provider.concurrency, (group) =>
        fetchGroupSafe(group, startedAt, deadlineAt),
      ),
    ]);

    const providers: ProviderRun[] = [satcatOutcome.run];
    const gpEntries: Array<{ record: GpRecord; group: string; fetchedAt: string }> = [];
    for (const outcome of primaryOutcomes) {
      providers.push(outcome.run);
      gpEntries.push(...outcome.entries);
    }

    const activeRun = providers.find((provider) => provider.name === gpName("active"));
    if (activeRun?.status === "ok") {
      // `active` already contains these subsets; do not download them again.
      for (const group of COVERED_GP_GROUPS) providers.push(coveredRun(group, startedAt));
    } else {
      // Fall back to the curated subsets when the active catalogue is not
      // available. Their caches often contain a usable partial catalogue.
      const coveredOutcomes = await mapWithConcurrency(COVERED_GP_GROUPS, CONFIG.provider.concurrency, (group) =>
        fetchGroupSafe(group, startedAt, deadlineAt),
      );
      for (const outcome of coveredOutcomes) {
        providers.push(outcome.run);
        gpEntries.push(...outcome.entries);
      }
    }

    const generatedAt = new Date().toISOString();
    const durationMs = Date.parse(generatedAt) - startedMs;
    const gpProviders = providers.filter((provider) => provider.name.startsWith(GP_PREFIX));
    const satcatSafe = satcatOutcome.run.status === "ok";
    const satcat = satcatOutcome.data;

    if (gpEntries.length === 0) {
      const completeness = buildCompleteness(providers, ZERO_TOTALS, 0);
      await repository.recordDegradedRun({
        startedAt,
        generatedAt,
        durationMs,
        providers,
        failedGroups: failedNames(providers),
        degradedGroups: degradedNames(providers),
        completeness,
      });
      throw new ProviderUnavailableError(
        "No orbital elements could be synchronized. All CelesTrak GP groups failed; the previous catalogue was preserved.",
      );
    }

    if (!gpProviders.some((provider) => provider.status === "ok")) {
      const completeness = buildCompleteness(providers, ZERO_TOTALS, 0);
      await repository.recordDegradedRun({
        startedAt,
        generatedAt,
        durationMs,
        providers,
        failedGroups: failedNames(providers),
        degradedGroups: degradedNames(providers),
        completeness,
      });
      throw new ProviderUnavailableError(
        "No fresh provider data was available. The previous catalogue snapshot was preserved.",
      );
    }

    const priorState = await repository.getCurrentState();
    const normalized = normalizeCatalogue(gpEntries, satcat);
    const needingIds = normalized.filter(needsBaselineMetadata).map((object) => object.noradId);
    const metadata = await repository.getBaselineMetadata(needingIds);
    const metadataById = new Map(metadata.map((entry) => [entry.noradId, entry]));
    const objects = normalized.map((object) => mergeMissingMetadata(object, metadataById.get(object.noradId)));
    const diff = await repository.compareSyncBaseline(objects.map(candidate), satcatSafe, trustedSources(gpProviders));
    const changes = applyDiff(objects, diff, generatedAt, priorState !== null);
    const publishedCatalogueCount = satcatSafe && satcat
      ? satcat.filter((record) => !record.DECAY_DATE).length
      : (priorState?.publishedCatalogueCount ?? null);
    const failedGroups = failedNames(providers);
    const degradedGroups = degradedNames(providers);
    const status = degradedGroups.length > 0 ? "degraded" : "ok";
    const completeness = buildCompleteness(providers, changes.totals, 0);

    const writeResult: WriteSnapshotResult = await repository.writeSnapshot(
      {
        generatedAt,
        publishedCatalogueCount,
        objectsToUpsert: changes.objectsToUpsert,
        removedNoradIds: changes.removedNoradIds,
        providers,
        changes: changes.changes,
      },
      {
        startedAt,
        durationMs,
        status,
        newObjects: changes.totals.newObjects,
        updatedElements: changes.updatedElements,
        failedGroups,
        degradedGroups,
        completeness,
      },
    );

    completeness.finalCatalogueSize = writeResult.objectCount;

    return {
      startedAt,
      generatedAt,
      durationMs,
      objectCount: writeResult.objectCount,
      newObjects: changes.totals.newObjects,
      updatedElements: changes.updatedElements,
      failedGroups,
      degradedGroups,
      providers,
      status,
      syncRunId: writeResult.syncRunId,
      completeness,
    };
  });
}
