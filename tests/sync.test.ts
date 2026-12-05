import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  fetchSatcat,
  fetchGpGroup,
  getCurrentState,
  getBaselineMetadata,
  compareSyncBaseline,
  writeSnapshot,
  recordDegradedRun,
} = vi.hoisted(() => ({
  fetchSatcat: vi.fn(),
  fetchGpGroup: vi.fn(),
  getCurrentState: vi.fn(),
  getBaselineMetadata: vi.fn(),
  compareSyncBaseline: vi.fn(),
  writeSnapshot: vi.fn(),
  recordDegradedRun: vi.fn(),
}));

vi.mock("@/lib/providers/celestrak-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers/celestrak-client")>();
  return { ...actual, fetchSatcat, fetchGpGroup };
});
vi.mock("@/lib/data/repositories", () => ({
  getCatalogueRepository: () => ({
    getCurrentState,
    getBaselineMetadata,
    compareSyncBaseline,
    writeSnapshot,
    recordDegradedRun,
  }),
}));
vi.mock("@/lib/data/sync-lock", () => ({
  withSyncLock: (task: () => Promise<unknown>) => task(),
}));

import { GP_GROUP_COVERAGE } from "@/lib/config";
import { ProviderNotModifiedError, type FetchResult, type GpPayload } from "@/lib/providers/celestrak-client";
import { synchronizeCatalogue } from "@/lib/data/sync";
import type {
  BaselineMetadata,
  SyncCandidate,
  SyncDiff,
} from "@/lib/data/repositories/types";

const gp = {
  OBJECT_NAME: "TEST OBJECT",
  OBJECT_ID: "2026-001A",
  EPOCH: "2026-11-28T21:05:16.896192",
  MEAN_MOTION: 15.0,
  ECCENTRICITY: 0.001,
  INCLINATION: 51.6,
  RA_OF_ASC_NODE: 10,
  ARG_OF_PERICENTER: 20,
  MEAN_ANOMALY: 30,
  EPHEMERIS_TYPE: 0,
  CLASSIFICATION_TYPE: "U",
  NORAD_CAT_ID: 60001,
  ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 1,
  BSTAR: 0.0001,
  MEAN_MOTION_DOT: 0,
  MEAN_MOTION_DDOT: 0,
};

const satcat = {
  OBJECT_NAME: "TEST OBJECT",
  OBJECT_ID: "2026-001A",
  NORAD_CAT_ID: 60001,
  OBJECT_TYPE: "PAY",
  OPS_STATUS_CODE: "+",
  OWNER: "TEST",
  LAUNCH_DATE: "2026-01-01",
  LAUNCH_SITE: "TYMSC",
  DECAY_DATE: "",
  PERIOD: "96",
  INCLINATION: "51.6",
  APOGEE: "400",
  PERIGEE: "390",
  RCS: "",
  DATA_STATUS_CODE: "",
  ORBIT_CENTER: "EA",
  ORBIT_TYPE: "IMP",
};

function result<T>(data: T, overrides: Partial<FetchResult<T>> = {}): FetchResult<T> {
  return {
    data,
    fetchedAt: "2026-11-29T00:00:00.000Z",
    cached: false,
    error: null,
    failureKind: "none",
    httpStatus: 200,
    bytes: 100,
    cacheAgeMs: 0,
    expected: null,
    note: null,
    ...overrides,
  };
}

function gpResult(records = [gp], overrides: Partial<FetchResult<GpPayload>> = {}) {
  return result(
    { records, rejected: 0, duplicates: 0, total: records.length },
    overrides,
  );
}

type BaselineRecord = BaselineMetadata & {
  recordHash: string;
  elementEpoch: string | null;
  elementSetNo: number | null;
  sources: string[];
};

function baselineObject(overrides: Partial<BaselineRecord> = {}): BaselineRecord {
  return {
    noradId: 60002,
    name: "OLD OBJECT",
    recordHash: "old-hash",
    elementEpoch: "2026-11-01T00:00:00.000Z",
    elementSetNo: 1,
    decayDate: null,
    sources: ["active"],
    internationalDesignator: "2020-001A",
    objectType: "PAYLOAD",
    sourceObjectType: "PAY",
    owner: "TEST",
    launchDate: "2020-01-01",
    launchSite: "AFETR",
    opsStatus: "OPERATIONAL",
    sourceOpsStatus: "+",
    ...overrides,
  };
}

let previousBaseline: BaselineRecord[] = [];
let previousPublishedCount: number | null = null;
let hasPreviousState = false;

function setBaseline(objects: BaselineRecord[], publishedCatalogueCount: number | null = 1): void {
  previousBaseline = objects;
  previousPublishedCount = publishedCatalogueCount;
  hasPreviousState = true;
}

function olderCandidate(candidate: SyncCandidate, prior: BaselineRecord): boolean {
  const incoming = candidate.elementEpoch ? Date.parse(candidate.elementEpoch) : Number.NaN;
  const stored = prior.elementEpoch ? Date.parse(prior.elementEpoch) : Number.NaN;
  if (!Number.isFinite(incoming) || !Number.isFinite(stored)) return false;
  return incoming < stored || (incoming === stored && (candidate.elementSetNo ?? 0) < (prior.elementSetNo ?? 0));
}

async function mockCompare(
  candidates: readonly SyncCandidate[],
  satcatSafe: boolean,
  trustedSources: readonly string[],
): Promise<SyncDiff> {
  const diff: SyncDiff = {
    newIds: [],
    updatedIds: [],
    updatedElementIds: [],
    unchangedCount: 0,
    olderSkippedCount: 0,
    removalSkippedCount: 0,
    removals: [],
  };
  const currentIds = new Set(candidates.map((candidate) => candidate.noradId));
  for (const candidate of candidates) {
    const prior = previousBaseline.find((entry) => entry.noradId === candidate.noradId);
    if (!prior) {
      diff.newIds.push(candidate.noradId);
    } else if (prior.recordHash === candidate.recordHash) {
      diff.unchangedCount++;
    } else if (olderCandidate(candidate, prior)) {
      diff.olderSkippedCount++;
    } else {
      diff.updatedIds.push(candidate.noradId);
      if (
        prior.elementEpoch !== candidate.elementEpoch ||
        prior.elementSetNo !== candidate.elementSetNo
      ) {
        diff.updatedElementIds.push(candidate.noradId);
      }
    }
  }
  for (const prior of previousBaseline) {
    if (currentIds.has(prior.noradId) || prior.decayDate) continue;
    const verified =
      satcatSafe &&
      prior.sources.length > 0 &&
      prior.sources.every(
        (source) =>
          trustedSources.includes(source) ||
          (GP_GROUP_COVERAGE[source] !== undefined && trustedSources.includes(GP_GROUP_COVERAGE[source])),
      );
    if (verified) diff.removals.push({ noradId: prior.noradId, name: prior.name });
    else diff.removalSkippedCount++;
  }
  return diff;
}

describe("catalogue synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    previousBaseline = [];
    previousPublishedCount = null;
    hasPreviousState = false;
    getCurrentState.mockImplementation(async () =>
      hasPreviousState
        ? {
            generatedAt: "2026-11-28T00:00:00.000Z",
            publishedCatalogueCount: previousPublishedCount,
            syncRunId: 1,
          }
        : null,
    );
    getBaselineMetadata.mockImplementation(async (ids: readonly number[]) =>
      previousBaseline.filter((entry) => ids.includes(entry.noradId)),
    );
    compareSyncBaseline.mockImplementation(mockCompare);
    writeSnapshot.mockResolvedValue({ syncRunId: 7, objectCount: 1 });
    recordDegradedRun.mockResolvedValue(undefined);
    fetchSatcat.mockResolvedValue(result([satcat]));
    fetchGpGroup.mockImplementation(async (group: string) => {
      if (group === "active") return gpResult();
      return gpResult([]);
    });
  });

  it("writes a transactional snapshot derived from providers", async () => {
    const result = await synchronizeCatalogue();
    expect(result.objectCount).toBe(1);
    expect(result.status).toBe("ok");
    expect(result.failedGroups).toEqual([]);
    expect(writeSnapshot).toHaveBeenCalledOnce();

    const [input, meta] = writeSnapshot.mock.calls[0];
    expect(input.objectsToUpsert).toHaveLength(1);
    expect(input.objectsToUpsert[0].objectType).toBe("PAYLOAD");
    expect(input.publishedCatalogueCount).toBe(1);
    expect(input.changes).toHaveLength(0);
    expect(meta.completeness.groupsExpected).toBe(15);
    expect(meta.completeness.groupsAttempted).toBe(7);
    expect(meta.completeness.groupsSuccessful).toBe(7);
    expect(meta.completeness.groupsCovered).toBe(8);
    expect(meta.completeness.recordsDownloaded).toBe(1);
    expect(recordDegradedRun).not.toHaveBeenCalled();
  });

  it("preserves the previous snapshot when every provider fails", async () => {
    fetchSatcat.mockRejectedValue(new Error("Provider unreachable"));
    fetchGpGroup.mockRejectedValue(new Error("Rate limited"));
    await expect(synchronizeCatalogue()).rejects.toThrow(/preserved/);
    expect(recordDegradedRun).toHaveBeenCalledOnce();
    expect(writeSnapshot).not.toHaveBeenCalled();

    const [degraded] = recordDegradedRun.mock.calls[0];
    expect(degraded.completeness.groupsFailed).toBe(15);
    expect(degraded.completeness.groupsSuccessful).toBe(0);
  });

  it("labels stale cached provider data instead of silently using it", async () => {
    fetchSatcat.mockResolvedValue(
      result([], {
        fetchedAt: "2026-11-20T00:00:00.000Z",
        cached: true,
        error: "Provider timed out",
        failureKind: "timeout",
        cacheAgeMs: 9 * 24 * 3_600_000,
      }),
    );
    const syncResult = await synchronizeCatalogue();
    expect(syncResult.providers[0].status).toBe("stale");
    expect(syncResult.providers[0].error).toBe("Provider timed out");
    expect(syncResult.status).toBe("degraded");
  });

  it("classifies CelesTrak's not-modified response without treating it as a provider failure", async () => {
    fetchGpGroup.mockRejectedValue(
      new ProviderNotModifiedError(null, "Provider reports no update since the last successful download"),
    );
    await expect(synchronizeCatalogue()).rejects.toThrow(/preserved/);
    const [degraded] = recordDegradedRun.mock.calls[0];
    expect(degraded.completeness.groupsNotVerified).toBe(15);
    expect(degraded.providers.some((provider: { failureKind: string }) => provider.failureKind === "not-modified")).toBe(true);
  });

  it("marks an incomplete replacement as incomplete and keeps serving cached records", async () => {
    fetchGpGroup.mockImplementation(async (group: string) => {
      if (group === "active") {
        return gpResult([gp], {
          cached: true,
          error: "active: provider returned 1 record versus 100 previously; refusing an incomplete replacement",
          failureKind: "incomplete-payload",
          cacheAgeMs: 3_600_000,
        });
      }
      return gpResult([]);
    });
    const result = await synchronizeCatalogue();
    const active = result.providers.find((provider) => provider.name.endsWith("active"));
    expect(active?.status).toBe("incomplete");
    expect(result.status).toBe("degraded");
  });

  it("removes objects only when every source group was verified", async () => {
    setBaseline([baselineObject()]);
    fetchGpGroup.mockImplementation(async (group: string) => {
      if (group === "active") return gpResult();
      return gpResult([]);
    });
    const result = await synchronizeCatalogue();
    const [input] = writeSnapshot.mock.calls[0];
    expect(input.removedNoradIds).toEqual([60002]);
    expect(input.changes.map((change: { kind: string }) => change.kind)).toContain("decayed");
    expect(result.completeness.recordsRemoved).toBe(1);
  });

  it("skips removals for an object whose source group was not verified", async () => {
    setBaseline([baselineObject({ sources: ["cosmos-2251-debris"] })]);
    fetchGpGroup.mockImplementation(async (group: string) => {
      if (group === "active") return gpResult();
      if (group === "cosmos-2251-debris") throw new Error("Provider unreachable");
      return gpResult([]);
    });
    const result = await synchronizeCatalogue();
    const [input] = writeSnapshot.mock.calls[0];
    expect(input.removedNoradIds).toEqual([]);
    expect(result.completeness.recordsRemovalSkipped).toBe(1);
  });

  it("skips all removals when SATCAT was not verified", async () => {
    setBaseline([
      baselineObject({ noradId: 60001, name: "OLD NAME", owner: "OLD OWNER" }),
      baselineObject(),
    ]);
    fetchSatcat.mockRejectedValue(new Error("Provider unreachable"));
    const result = await synchronizeCatalogue();
    const [input] = writeSnapshot.mock.calls[0];
    expect(input.removedNoradIds).toEqual([]);
    expect(result.completeness.recordsRemovalSkipped).toBe(1);
    expect(
      input.objectsToUpsert.find((object: { noradId: number }) => object.noradId === 60001)?.owner,
    ).toBe("OLD OWNER");
  });

  it("detects newly ingested objects against a previous baseline", async () => {
    setBaseline([]);
    const result = await synchronizeCatalogue();
    expect(result.newObjects).toBe(1);
    const [input] = writeSnapshot.mock.calls[0];
    expect(input.changes[0].kind).toBe("new");
  });
});
