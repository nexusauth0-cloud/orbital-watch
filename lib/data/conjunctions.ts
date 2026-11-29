import {
  eciToEcf,
  gstime,
  propagate,
  type EciVec3,
  type SatRec,
} from "satellite.js";
import { createSatrec } from "@/lib/orbital/propagate";
import type { CatalogSnapshot, OrbitalObject } from "@/lib/types";

export interface ConjunctionCandidate {
  noradA: number;
  noradB: number;
  nameA: string;
  nameB: string;
  typeA: string;
  typeB: string;
  distanceKm: number;
  relativeSpeedKmS: number;
  minDistanceKm: number;
  minTime: string;
  time: string;
}

interface State {
  object: OrbitalObject;
  satrec: SatRec;
  position: EciVec3<number>;
  velocity: EciVec3<number>;
  elementFingerprint: string | null;
}

interface ConjunctionScreenResult {
  candidates: ConjunctionCandidate[];
  screened: number;
  windowMinutes: number;
  coLocatedPairsExcluded: number;
}

// Near-identical element sets with very low relative motion usually describe
// attached, co-manifest or formation-flying catalogue entries, not independent
// encounter events. These are counted separately and withheld from the candidate list.
const CO_LOCATED_RELATIVE_SPEED_KM_S = 0.01;

function elementFingerprint(object: OrbitalObject): string | null {
  const e = object.elements;
  if (!e) return null;
  return JSON.stringify([
    e.epoch,
    e.meanMotion,
    e.eccentricity,
    e.inclination,
    e.raan,
    e.argPerigee,
    e.meanAnomaly,
    e.bstar,
    e.meanMotionDot,
    e.meanMotionDdot,
    e.ephemerisType,
    e.classificationType,
  ]);
}

function isCoLocated(a: State, b: State, relativeSpeedKmS: number): boolean {
  const sameElements = a.elementFingerprint !== null && a.elementFingerprint === b.elementFingerprint;
  return sameElements || relativeSpeedKmS < CO_LOCATED_RELATIVE_SPEED_KM_S;
}

function ecfDistance(a: EciVec3<number>, b: EciVec3<number>, time: Date): number {
  const gmst = gstime(time);
  const pa = eciToEcf(a, gmst);
  const pb = eciToEcf(b, gmst);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
}

function magnitude(v: EciVec3<number>): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

/**
 * Preliminary geometric proximity screening only. It finds catalogued pairs
 * closer than a configurable distance at a chosen epoch and refines the
 * closest approach within a short window. Co-located catalogue entries are
 * counted separately and excluded from encounter candidates. No covariance,
 * uncertainty or collision probability is computed or implied.
 */
export function screenConjunctions(
  snapshot: CatalogSnapshot,
  time: Date,
  thresholdKm = 50,
  limit = 50,
): ConjunctionScreenResult {
  const cellSize = Math.max(1, thresholdKm);
  const states: State[] = [];
  for (const object of snapshot.objects) {
    if (!object.elements) continue;
    try {
      const satrec = createSatrec(object);
      const result = propagate(satrec, time);
      if (!result?.position || !result.velocity) continue;
      states.push({
        object,
        satrec,
        position: result.position,
        velocity: result.velocity,
        elementFingerprint: elementFingerprint(object),
      });
    } catch {
      // Invalid element sets are skipped, not exposed as candidate events.
    }
  }

  const cells = new Map<string, State[]>();
  const cellKey = (state: State) => {
    const gmst = gstime(time);
    const ecf = eciToEcf(state.position, gmst);
    return `${Math.floor(ecf.x / cellSize)},${Math.floor(ecf.y / cellSize)},${Math.floor(ecf.z / cellSize)}`;
  };
  for (const state of states) {
    const key = cellKey(state);
    const cell = cells.get(key);
    if (cell) cell.push(state);
    else cells.set(key, [state]);
  }

  const candidates: ConjunctionCandidate[] = [];
  const seen = new Set<string>();
  let coLocatedPairsExcluded = 0;
  for (const state of states) {
    const gmst = gstime(time);
    const p = eciToEcf(state.position, gmst);
    const cx = Math.floor(p.x / cellSize);
    const cy = Math.floor(p.y / cellSize);
    const cz = Math.floor(p.z / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const neighbors = cells.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? [];
          for (const other of neighbors) {
            if (other.object.noradId <= state.object.noradId) continue;
            const key = `${state.object.noradId}:${other.object.noradId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const distance = ecfDistance(state.position, other.position, time);
            if (distance > thresholdKm) continue;
            const relative = {
              x: state.velocity.x - other.velocity.x,
              y: state.velocity.y - other.velocity.y,
              z: state.velocity.z - other.velocity.z,
            };
            const relativeSpeedKmS = magnitude(relative);
            if (isCoLocated(state, other, relativeSpeedKmS)) {
              coLocatedPairsExcluded++;
              continue;
            }
            candidates.push({
              noradA: state.object.noradId,
              noradB: other.object.noradId,
              nameA: state.object.name,
              nameB: other.object.name,
              typeA: state.object.objectType,
              typeB: other.object.objectType,
              distanceKm: distance,
              relativeSpeedKmS,
              minDistanceKm: distance,
              minTime: time.toISOString(),
              time: time.toISOString(),
            });
          }
        }
      }
    }
  }

  candidates.sort((a, b) => a.distanceKm - b.distanceKm);
  const windowMs = 10 * 60_000;
  for (const candidate of candidates.slice(0, 200)) {
    const a = states.find((state) => state.object.noradId === candidate.noradA);
    const b = states.find((state) => state.object.noradId === candidate.noradB);
    if (!a || !b) continue;
    for (let offset = -10; offset <= 10; offset++) {
      const sampleTime = new Date(time.getTime() + offset * 60_000);
      const resultA = propagate(a.satrec, sampleTime);
      const resultB = propagate(b.satrec, sampleTime);
      if (!resultA?.position || !resultB?.position) continue;
      const distance = ecfDistance(resultA.position, resultB.position, sampleTime);
      if (distance < candidate.minDistanceKm) {
        candidate.minDistanceKm = distance;
        candidate.minTime = sampleTime.toISOString();
        candidate.relativeSpeedKmS = magnitude({
          x: resultA.velocity!.x - resultB.velocity!.x,
          y: resultA.velocity!.y - resultB.velocity!.y,
          z: resultA.velocity!.z - resultB.velocity!.z,
        });
      }
    }
  }
  candidates.sort((a, b) => a.minDistanceKm - b.minDistanceKm);
  return {
    candidates: candidates.slice(0, limit),
    screened: states.length,
    windowMinutes: windowMs / 60_000,
    coLocatedPairsExcluded,
  };
}
