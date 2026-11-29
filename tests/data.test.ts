import { describe, expect, it } from "vitest";
import { parseGpResponse } from "@/lib/providers/schema";
import { parseSatcatCsv } from "@/lib/providers/celestrak-client";
import { classifySatcatType, mapOpsStatus, normalizeCatalogue } from "@/lib/data/normalize";
import { catalogQuerySchema, queryCatalog } from "@/lib/data/queries";
import { computeStats } from "@/lib/data/stats";
import type { CatalogSnapshot } from "@/lib/types";

const gp = [
  {
    OBJECT_NAME: "ISS (ZARYA)",
    OBJECT_ID: "1998-067A",
    EPOCH: "2026-11-28T21:05:16.896192",
    MEAN_MOTION: 15.49647047,
    ECCENTRICITY: 0.00074341,
    INCLINATION: 51.6313,
    RA_OF_ASC_NODE: 205.0615,
    ARG_OF_PERICENTER: 75.453,
    MEAN_ANOMALY: 284.7282,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: "U",
    NORAD_CAT_ID: 25544,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 59728,
    BSTAR: 9.3977017e-5,
    MEAN_MOTION_DOT: 4.847e-5,
    MEAN_MOTION_DDOT: 0,
  },
];

describe("provider validation", () => {
  it("validates GP records and rejects malformed entries", () => {
    const result = parseGpResponse([...gp, { ...gp[0], NORAD_CAT_ID: -1 }, { NORAD_CAT_ID: 1 }]);
    expect(result.records).toHaveLength(1);
    expect(result.rejected).toBe(2);
    expect(() => parseGpResponse({ error: "Invalid query" })).toThrow(/not an array/);
  });

  it("parses SATCAT CSV including quoted fields and skips invalid IDs", () => {
    const csv = [
      "OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE",
      'DEB \"A\",2020-001DEB,50001,DEB,-,CIS,2020-01-01,TYMSC,,92.0,51.6,420,410,0.01,,EA,IMP',
      "BAD,2020-001X,nope,PAY,+,US,2020-01-01,AFETR,,,,,,,,,",
    ].join("\n");
    const records = parseSatcatCsv(csv);
    expect(records).toHaveLength(1);
    expect(records[0].NORAD_CAT_ID).toBe(50001);
    expect(records[0].OBJECT_TYPE).toBe("DEB");
  });

  it("classifies SATCAT codes without guessing", () => {
    expect(classifySatcatType("PAY")).toBe("PAYLOAD");
    expect(classifySatcatType("R/B")).toBe("ROCKET_BODY");
    expect(classifySatcatType("DEB")).toBe("DEBRIS");
    expect(classifySatcatType("???")).toBe("UNKNOWN");
    expect(classifySatcatType(null)).toBe("UNKNOWN");
    expect(mapOpsStatus("+").status).toBe("OPERATIONAL");
    expect(mapOpsStatus("D").status).toBe("DECAYED");
    expect(mapOpsStatus("?").status).toBe("UNKNOWN");
  });
});

describe("normalization and deduplication", () => {
  it("deduplicates by NORAD ID and retains group provenance", () => {
    const objects = normalizeCatalogue(
      [
        { record: gp[0] as never, group: "stations", fetchedAt: "2026-11-29T00:00:00Z" },
        { record: gp[0] as never, group: "visual", fetchedAt: "2026-11-29T00:00:00Z" },
      ],
      null,
    );
    expect(objects).toHaveLength(1);
    expect(objects[0].sources).toEqual(["stations", "visual"]);
    expect(objects[0].derived?.orbitClass).toBe("LEO");
    expect(objects[0].objectType).toBe("UNKNOWN");
  });

  it("merges SATCAT metadata and marks debris groups", () => {
    const satcat = parseSatcatCsv(
      [
        "OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE",
        "ISS (ZARYA),1998-067A,25544,PAY,+,ISS,1998-11-20,TYMSC,,92.9,51.6,420,410,,,EA,IMP",
      ].join("\n"),
    );
    const objects = normalizeCatalogue(
      [{ record: gp[0] as never, group: "stations", fetchedAt: "2026-11-29T00:00:00Z" }],
      satcat,
    );
    expect(objects[0].objectType).toBe("PAYLOAD");
    expect(objects[0].opsStatus).toBe("OPERATIONAL");
    expect(objects[0].launchDate).toBe("1998-11-20");
    expect(objects[0].owner).toBe("ISS");
  });
});

describe("catalogue query validation", () => {
  const snapshot: CatalogSnapshot = {
    version: 1,
    generatedAt: "2026-11-29T00:00:00Z",
    objects: normalizeCatalogue(
      [
        { record: gp[0] as never, group: "stations", fetchedAt: "2026-11-29T00:00:00Z" },
        {
          record: { ...gp[0], NORAD_CAT_ID: 25545, OBJECT_NAME: "DEBRIS TEST", INCLINATION: 98.2, MEAN_MOTION: 14.2 } as never,
          group: "fengyun-1c-debris",
          fetchedAt: "2026-11-29T00:00:00Z",
        },
      ],
      null,
    ),
    providers: [],
    publishedCatalogueCount: 2,
    changes: [],
  };

  it("rejects invalid parameters", () => {
    expect(catalogQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ limit: 10_000 }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ type: "ALIEN" }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ minAltitude: 500 }).success).toBe(true);
  });

  it("filters, sorts and paginates real records", () => {
    const all = queryCatalog(snapshot, catalogQuerySchema.parse({}));
    expect(all.total).toBe(2);
    const debris = queryCatalog(snapshot, catalogQuerySchema.parse({ q: "debris" }));
    expect(debris.total).toBe(1);
    expect(debris.items[0].objectType).toBe("DEBRIS");
    const byId = queryCatalog(snapshot, catalogQuerySchema.parse({ q: "25544" }));
    expect(byId.items[0].noradId).toBe(25544);
    const descending = queryCatalog(snapshot, catalogQuerySchema.parse({ sort: "noradId", order: "desc" }));
    expect(descending.items[0].noradId).toBe(25545);
    const limited = queryCatalog(snapshot, catalogQuerySchema.parse({ limit: 1, page: 2 }));
    expect(limited.items[0].noradId).toBe(25545);
    const noAltitude = queryCatalog(snapshot, catalogQuerySchema.parse({ minAltitude: 1000 }));
    expect(noAltitude.total).toBe(0);
  });

  it("computes stats with explicit unavailable states", () => {
    const stats = computeStats(snapshot);
    expect(stats.totalObjects).toBe(2);
    expect(stats.withOrbitalData).toBe(2);
    expect(stats.cataloguedDebris).toBe(1);
    expect(stats.publishedCatalogueCount).toBe(2);
    expect(computeStats(null).lastSync).toBeNull();
  });
});
