import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  fetchSatcat,
  fetchGpGroup,
  getSyncBaseline,
  writeSnapshot,
  recordDegradedRun,
} = vi.hoisted(() => ({
  fetchSatcat: vi.fn(),
  fetchGpGroup: vi.fn(),
  getSyncBaseline: vi.fn(),
  writeSnapshot: vi.fn(),
  recordDegradedRun: vi.fn(),
}));

vi.mock("@/lib/providers/celestrak-client", () => ({ fetchSatcat, fetchGpGroup }));
vi.mock("@/lib/data/repositories", () => ({
  getCatalogueRepository: () => ({ getSyncBaseline, writeSnapshot, recordDegradedRun }),
}));
vi.mock("@/lib/data/sync-lock", () => ({
  withSyncLock: (task: () => Promise<unknown>) => task(),
}));

import { synchronizeCatalogue } from "@/lib/data/sync";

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

describe("catalogue synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSyncBaseline.mockResolvedValue(null);
    writeSnapshot.mockResolvedValue(42);
    recordDegradedRun.mockResolvedValue(undefined);
    fetchSatcat.mockResolvedValue({
      data: [
        {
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
        },
      ],
      fetchedAt: "2026-11-29T00:00:00Z",
      cached: false,
      error: null,
    });
    fetchGpGroup.mockImplementation(async (group: string) => {
      if (group !== "active") {
        return { data: { records: [], rejected: 0 }, fetchedAt: "2026-11-29T00:00:00Z", cached: true, error: null };
      }
      return {
        data: { records: [gp], rejected: 0 },
        fetchedAt: "2026-11-29T00:00:00Z",
        cached: false,
        error: null,
      };
    });
  });

  it("writes a transactional snapshot derived from providers", async () => {
    const result = await synchronizeCatalogue();
    expect(result.objectCount).toBe(1);
    expect(result.status).toBe("ok");
    expect(result.failedGroups).toEqual([]);
    expect(writeSnapshot).toHaveBeenCalledOnce();

    const [input] = writeSnapshot.mock.calls[0];
    expect(input.objectsToUpsert).toHaveLength(1);
    expect(input.objectsToUpsert[0].objectType).toBe("PAYLOAD");
    expect(input.publishedCatalogueCount).toBe(1);
    expect(input.changes).toHaveLength(0);
    expect(recordDegradedRun).not.toHaveBeenCalled();
  });

  it("preserves the previous snapshot when every provider fails", async () => {
    fetchSatcat.mockRejectedValue(new Error("Provider unreachable"));
    fetchGpGroup.mockRejectedValue(new Error("Rate limited"));
    await expect(synchronizeCatalogue()).rejects.toThrow(/preserved/);
    expect(recordDegradedRun).toHaveBeenCalledOnce();
    expect(writeSnapshot).not.toHaveBeenCalled();
  });

  it("labels stale cached provider data instead of silently using it", async () => {
    fetchSatcat.mockResolvedValue({
      data: [],
      fetchedAt: "2026-11-20T00:00:00Z",
      cached: true,
      error: "Provider timed out",
    });
    const result = await synchronizeCatalogue();
    expect(result.providers[0].status).toBe("stale");
    expect(result.providers[0].error).toBe("Provider timed out");
  });

  it("detects newly ingested objects against a previous baseline", async () => {
    getSyncBaseline.mockResolvedValue({
      generatedAt: "2026-11-28T00:00:00Z",
      publishedCatalogueCount: 0,
      objects: [],
    });
    const result = await synchronizeCatalogue();
    expect(result.newObjects).toBe(1);
    const [input] = writeSnapshot.mock.calls[0];
    expect(input.changes[0].kind).toBe("new");
  });
});
