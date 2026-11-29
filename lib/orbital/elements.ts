import type { DerivedOrbit, OrbitClass, OrbitalElements } from "@/lib/types";

export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_MU_KM3_S2 = 398600.4418;

/**
 * Documented orbit-class boundaries used throughout ORBITAL WATCH.
 * These are operational display bands, not legal or authoritative definitions.
 * LEO: apogee < 2,000 km
 * MEO: perigee >= 2,000 km and apogee < 35,000 km
 * GEO: perigee >= 35,000 km, inclination < 5 deg and eccentricity < 0.01
 * HEO: any orbit reaching >= 35,000 km apogee that is not GEO, or a crossing orbit
 * OTHER: elements unavailable
 */
export const ORBIT_BOUNDARIES = {
  leoApogeeKm: 2_000,
  meoApogeeKm: 35_000,
  geoPerigeeKm: 35_000,
  geoInclinationDeg: 5,
  geoEccentricity: 0.01,
} as const;

export function classifyOrbit(values: {
  apogeeKm: number;
  perigeeKm: number;
  inclination: number;
  eccentricity: number;
}): OrbitClass {
  const b = ORBIT_BOUNDARIES;
  const { apogeeKm, perigeeKm, inclination, eccentricity } = values;
  if (![apogeeKm, perigeeKm, inclination, eccentricity].every(Number.isFinite)) return "OTHER";
  if (apogeeKm >= b.geoPerigeeKm) {
    if (
      perigeeKm >= b.geoPerigeeKm - 300 &&
      Math.abs(inclination) < b.geoInclinationDeg &&
      eccentricity < b.geoEccentricity
    ) {
      return "GEO";
    }
    return "HEO";
  }
  if (perigeeKm >= b.leoApogeeKm && apogeeKm < b.meoApogeeKm) return "MEO";
  if (apogeeKm < b.leoApogeeKm && perigeeKm < b.leoApogeeKm) return "LEO";
  return "HEO";
}

/** Two-body estimates derived from mean elements. These are not measurements. */
export function deriveOrbit(elements: OrbitalElements | null): DerivedOrbit | null {
  if (!elements) return null;
  const n = elements.meanMotion;
  const e = elements.eccentricity;
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(e) || e < 0 || e >= 1) return null;

  const meanMotionRadS = (n * 2 * Math.PI) / 86_400;
  const semiMajorAxisKm = Math.cbrt(EARTH_MU_KM3_S2 / (meanMotionRadS * meanMotionRadS));
  const apogeeKm = semiMajorAxisKm * (1 + e) - EARTH_RADIUS_KM;
  const perigeeKm = semiMajorAxisKm * (1 - e) - EARTH_RADIUS_KM;
  const periodMinutes = 1_440 / n;
  const meanVelocityKmS = Math.sqrt(EARTH_MU_KM3_S2 / semiMajorAxisKm);

  return {
    semiMajorAxisKm,
    apogeeKm,
    perigeeKm,
    meanAltitudeKm: semiMajorAxisKm - EARTH_RADIUS_KM,
    periodMinutes,
    meanVelocityKmS,
    orbitClass: classifyOrbit({
      apogeeKm,
      perigeeKm,
      inclination: elements.inclination,
      eccentricity: e,
    }),
  };
}

/** Age of an element set in days relative to an explicit reference time. */
export function elementAgeDays(epoch: string | null, now: Date): number | null {
  if (!epoch) return null;
  const time = Date.parse(epoch);
  if (!Number.isFinite(time)) return null;
  return (now.getTime() - time) / 86_400_000;
}
