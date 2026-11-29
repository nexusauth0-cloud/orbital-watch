import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchSatcat, fetchGpGroup, readSnapshot, writeSnapshot, appendHistory } = vi.hoisted(() => ({
  fetchSatcat: vi.fn(),
  fetchGpGroup: vi.fn(),
  readSnapshot: vi.fn(),
  writeSnapshot: vi.fn(),
  appendHistory: vi.fn(),
}));

vi.mock("@/lib/providers/celestrak-client", () => ({ fetchSatcat, fetchGpGroup }));
vi.mock("@/lib/data/store", () => ({
  readSnapshot,
  writeSnapshot,
  appendHistory,
  withSyncLock: (task: () => Promise<unknown>) => task(),
}));

import { synchronizeCatalogue } from "@/lib/data/sync";
import type { CatalogSnapshot } from "@/lib/types";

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
    readSnapshot.mockResolvedValue(null);
    writeSnapshot.mockResolvedValue(undefined);
    appendHistory.mockResolvedValue(undefined);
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

  it("writes a snapshot derived from providers and records a checkpoint", async () => {
    const result = await synchronizeCatalogue();
    expect(result.snapshot.objects).toHaveLength(1);
    expect(result.snapshot.objects[0].objectType).toBe("PAYLOAD");
    expect(result.snapshot.publishedCatalogueCount).toBe(1);
    expect(result.snapshot.changes).toHaveLength(0);
    expect(writeSnapshot).toHaveBeenCalledOnce();
    expect(appendHistory).toHaveBeenCalledOnce();
    expect(result.failedGroups).toEqual([]);
  });

  it("preserves the previous snapshot when every provider fails", async () => {
    fetchSatcat.mockRejectedValue(new Error("Provider unreachable"));
    fetchGpGroup.mockRejectedValue(new Error("Rate limited"));
    await expect(synchronizeCatalogue()).rejects.toThrow(/preserved/);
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
    expect(result.snapshot.providers[0].status).toBe("stale");
    expect(result.snapshot.providers[0].error).toBe("Provider timed out");
  });

  it("detects newly ingested objects against a previous snapshot", async () => {
    const previous: CatalogSnapshot = {
      version: 1,
      generatedAt: "2026-11-28T00:00:00Z",
      objects: [],
      providers: [],
      publishedCatalogueCount: 0,
      changes: [],
    };
    readSnapshot.mockResolvedValue(previous);
    const result = await synchronizeCatalogue();
    expect(result.newObjects).toBe(1);
    expect(result.snapshot.changes[0].kind).toBe("new");
  });
});
