import { describe, expect, it } from "vitest";
import { classifyOrbit, deriveOrbit, elementAgeDays, ORBIT_BOUNDARIES } from "@/lib/orbital/elements";
import { createSatrec, propagateObject, sampleTrajectory } from "@/lib/orbital/propagate";
import { ecefToScene, geodeticToScene } from "@/lib/visualization/geo";
import { normalizeEpoch } from "@/lib/data/normalize";
import type { OrbitalObject } from "@/lib/types";

const issGp = {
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

function issObject(): OrbitalObject {
  const epoch = normalizeEpoch(issGp.EPOCH);
  return {
    noradId: issGp.NORAD_CAT_ID,
    internationalDesignator: issGp.OBJECT_ID,
    name: issGp.OBJECT_NAME,
    objectType: "PAYLOAD",
    sourceObjectType: "PAY",
    owner: "ISS",
    launchDate: "1998-11-20",
    launchSite: "TYMSC",
    opsStatus: "OPERATIONAL",
    sourceOpsStatus: "+",
    decayDate: null,
    elements: {
      epoch,
      meanMotion: issGp.MEAN_MOTION,
      eccentricity: issGp.ECCENTRICITY,
      inclination: issGp.INCLINATION,
      raan: issGp.RA_OF_ASC_NODE,
      argPerigee: issGp.ARG_OF_PERICENTER,
      meanAnomaly: issGp.MEAN_ANOMALY,
      bstar: issGp.BSTAR,
      meanMotionDot: issGp.MEAN_MOTION_DOT,
      meanMotionDdot: issGp.MEAN_MOTION_DDOT,
      ephemerisType: 0,
      classificationType: "U",
      elementSetNo: 999,
      revAtEpoch: 59728,
    },
    tle: null,
    derived: null,
    sources: ["stations"],
    updatedAt: "2026-11-29T00:00:00.000Z",
  };
}

describe("OMM epoch and element derivation", () => {
  it("treats CelesTrak epochs without a designator as UTC", () => {
    expect(normalizeEpoch(issGp.EPOCH)).toBe("2026-11-28T21:05:16.896Z");
    expect(normalizeEpoch("2026-11-28T21:05:16Z")).toBe("2026-11-28T21:05:16.000Z");
    expect(normalizeEpoch("invalid")).toBe("");
  });

  it("derives LEO apogee/perigee/period consistent with the ISS", () => {
    const object = issObject();
    object.derived = deriveOrbit(object.elements);
    expect(object.derived).not.toBeNull();
    expect(object.derived!.orbitClass).toBe("LEO");
    expect(object.derived!.periodMinutes).toBeCloseTo(92.9, 0);
    expect(object.derived!.apogeeKm).toBeGreaterThan(410);
    expect(object.derived!.apogeeKm).toBeLessThan(430);
    expect(object.derived!.perigeeKm).toBeLessThan(object.derived!.apogeeKm);
    expect(object.derived!.meanVelocityKmS).toBeGreaterThan(7.6);
    expect(object.derived!.meanVelocityKmS).toBeLessThan(7.8);
  });

  it("uses documented orbit boundaries and rejects invalid elements", () => {
    expect(classifyOrbit({ apogeeKm: 500, perigeeKm: 400, inclination: 51, eccentricity: 0.001 })).toBe("LEO");
    expect(classifyOrbit({ apogeeKm: 20_000, perigeeKm: 19_000, inclination: 55, eccentricity: 0.02 })).toBe("MEO");
    expect(classifyOrbit({ apogeeKm: 35_786, perigeeKm: 35_700, inclination: 0.05, eccentricity: 0.0001 })).toBe("GEO");
    expect(classifyOrbit({ apogeeKm: 40_000, perigeeKm: 300, inclination: 63, eccentricity: 0.7 })).toBe("HEO");
    expect(classifyOrbit({ apogeeKm: Number.NaN, perigeeKm: 300, inclination: 0, eccentricity: 0 })).toBe("OTHER");
    expect(ORBIT_BOUNDARIES.leoApogeeKm).toBe(2_000);
    expect(deriveOrbit(null)).toBeNull();
    expect(deriveOrbit({ ...issObject().elements!, eccentricity: 1.2 })).toBeNull();
  });

  it("computes element age against an explicit reference time", () => {
    const object = issObject();
    expect(elementAgeDays(object.elements!.epoch, new Date("2026-11-30T21:05:16.896Z"))).toBeCloseTo(2, 5);
    expect(elementAgeDays(null, new Date())).toBeNull();
  });
});

describe("SGP4 propagation and frame conversion", () => {
  it("propagates an OMM record and returns an ECEF state near the ISS", () => {
    const position = propagateObject(issObject(), new Date("2026-11-29T00:00:00.000Z"));
    const radius = Math.hypot(position.x, position.y, position.z);
    expect(radius).toBeGreaterThan(6_700);
    expect(radius).toBeLessThan(6_900);
    expect(position.altitudeKm).toBeGreaterThan(350);
    expect(position.altitudeKm).toBeLessThan(450);
    expect(position.latitude).toBeGreaterThanOrEqual(-90);
    expect(position.latitude).toBeLessThanOrEqual(90);
    expect(position.longitude).toBeGreaterThanOrEqual(-180);
    expect(position.longitude).toBeLessThanOrEqual(180);
    expect(position.velocityKmS).toBeGreaterThan(7);
    expect(position.velocityKmS).toBeLessThan(8);
  });

  it("creates a propagator from valid elements and rejects missing ones", () => {
    expect(createSatrec(issObject()).satnum).toBe("25544");
    const missing: OrbitalObject = { ...issObject(), elements: null };
    expect(() => createSatrec(missing)).toThrow(/No orbital elements/);
  });

  it("samples a bounded ECEF trajectory in scene units", () => {
    const path = sampleTrajectory(issObject(), new Date("2026-11-29T00:00:00Z"), new Date("2026-11-29T01:00:00Z"), 12);
    expect(path.length).toBeGreaterThan(5);
    expect(path.length).toBeLessThanOrEqual(13);
    for (const [x, y, z] of path) {
      expect(Math.hypot(x, y, z)).toBeGreaterThan(1);
      expect(Math.hypot(x, y, z)).toBeLessThan(1.2);
    }
  });

  it("maps ECEF axes consistently to the three.js scene", () => {
    expect(ecefToScene(6378.137, 0, 0)).toEqual([1, 0, 0]);
    expect(ecefToScene(0, 6378.137, 0)).toEqual([0, 0, -1]);
    expect(ecefToScene(0, 0, 6378.137)).toEqual([0, 1, 0]);
    const greenwich = geodeticToScene(0, 0, 0);
    expect(greenwich[0]).toBeCloseTo(1, 6);
    expect(Math.abs(greenwich[2])).toBeLessThan(1e-6);
  });
});
