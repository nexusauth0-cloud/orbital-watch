import { describe, expect, it } from "vitest";
import { screenConjunctions } from "@/lib/data/conjunctions";
import { normalizeCatalogue } from "@/lib/data/normalize";
import type { CatalogSnapshot } from "@/lib/types";

const gp = {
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
};

const epoch = new Date("2026-11-28T21:05:16.896Z");

function object(noradId: number, name: string, overrides: Record<string, unknown> = {}) {
  return normalizeCatalogue(
    [
      {
        record: { ...gp, NORAD_CAT_ID: noradId, OBJECT_NAME: name, ...overrides } as never,
        group: "stations",
        fetchedAt: "2026-11-29T00:00:00Z",
      },
    ],
    null,
  )[0];
}

function snapshot(objects: ReturnType<typeof object>[]): CatalogSnapshot {
  return {
    version: 1,
    generatedAt: "2026-11-29T00:00:00Z",
    objects,
    providers: [],
    publishedCatalogueCount: objects.length,
    changes: [],
  };
}

describe("preliminary conjunction screening", () => {
  it("excludes attached catalogue entries that share an element set", () => {
    const result = screenConjunctions(
      snapshot([
        object(25544, "ISS (ZARYA)"),
        object(25575, "ISS (UNITY)", { REV_AT_EPOCH: 58677 }),
      ]),
      epoch,
      50,
    );
    expect(result.candidates).toHaveLength(0);
    expect(result.coLocatedPairsExcluded).toBe(1);
  });

  it("retains genuinely distinct nearby element sets as candidates", () => {
    const result = screenConjunctions(
      snapshot([
        object(25544, "ISS (ZARYA)"),
        object(60001, "NEARBY OBJECT", { RA_OF_ASC_NODE: gp.RA_OF_ASC_NODE + 0.2, REV_AT_EPOCH: 1 }),
      ]),
      epoch,
      50,
    );
    expect(result.coLocatedPairsExcluded).toBe(0);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].distanceKm).toBeLessThan(50);
    expect(result.candidates[0].relativeSpeedKmS).toBeGreaterThan(0.01);
  });

  it("reports how many element sets were propagated", () => {
    const result = screenConjunctions(snapshot([object(25544, "ISS (ZARYA)")]), epoch, 50);
    expect(result.screened).toBe(1);
    expect(result.candidates).toHaveLength(0);
  });

  it("bounds a dense co-located cluster without retaining every pair", () => {
    const count = 600;
    const objects = Array.from({ length: count }, (_, index) =>
      object(70000 + index, `CLUSTER ${index}`),
    );
    const started = Date.now();
    const result = screenConjunctions(snapshot(objects), epoch, 50);
    expect(result.screened).toBe(count);
    expect(result.candidates).toHaveLength(0);
    expect(result.coLocatedPairsExcluded).toBe((count * (count - 1)) / 2);
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
