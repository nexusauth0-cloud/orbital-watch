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
  /** ECEF position at the requested epoch; computed once per object. */
  ecf: EciVec3<number>;
  cellX: number;
  cellY: number;
  cellZ: number;
  elementFingerprint: string | null;
}

interface ConjunctionScreenResult {
  candidates: ConjunctionCandidate[];
  screened: number;
  windowMinutes: number;
  coLocatedPairsExcluded: number;
}

interface RankedCandidate {
  candidate: ConjunctionCandidate;
  order: number;
}

// Near-identical element sets with very low relative motion usually describe
// attached, co-manifest or formation-flying catalogue entries, not independent
// encounter events. These are counted separately and withheld from the candidate list.
const CO_LOCATED_RELATIVE_SPEED_KM_S = 0.01;
/** Only the closest pairs are refined and returned; retain a bounded pool. */
const REFINEMENT_POOL_SIZE = 200;
const REFINEMENT_OFFSETS = 10;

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

function finiteVector(value: unknown): value is EciVec3<number> {
  return (
    typeof value === "object" &&
    value !== null &&
    Number.isFinite((value as EciVec3<number>).x) &&
    Number.isFinite((value as EciVec3<number>).y) &&
    Number.isFinite((value as EciVec3<number>).z)
  );
}

function ecfDistance(a: EciVec3<number>, b: EciVec3<number>, gmst: number): number {
  const pa = eciToEcf(a, gmst);
  const pb = eciToEcf(b, gmst);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
}

function magnitude(v: EciVec3<number>): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * Lexicographically forward cell offsets. Combined with same-cell index
 * ordering, this visits every unordered neighboring pair exactly once without
 * a global string Set.
 */
const FORWARD_OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 1],
  [0, 1, -1],
  [0, 1, 0],
  [0, 1, 1],
  [1, -1, -1],
  [1, -1, 0],
  [1, -1, 1],
  [1, 0, -1],
  [1, 0, 0],
  [1, 0, 1],
  [1, 1, -1],
  [1, 1, 0],
  [1, 1, 1],
];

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
  const epochGmst = gstime(time);
  for (const object of snapshot.objects) {
    if (!object.elements) continue;
    try {
      const satrec = createSatrec(object);
      const result = propagate(satrec, time);
      if (!finiteVector(result?.position) || !finiteVector(result?.velocity)) continue;
      const ecf = eciToEcf(result.position, epochGmst);
      if (!finiteVector(ecf)) continue;
      states.push({
        object,
        satrec,
        position: result.position,
        velocity: result.velocity,
        ecf,
        cellX: Math.floor(ecf.x / cellSize),
        cellY: Math.floor(ecf.y / cellSize),
        cellZ: Math.floor(ecf.z / cellSize),
        elementFingerprint: elementFingerprint(object),
      });
    } catch {
      // Invalid element sets are skipped, not exposed as candidate events.
    }
  }

  const cells = new Map<string, State[]>();
  for (const state of states) {
    const key = cellKey(state.cellX, state.cellY, state.cellZ);
    const cell = cells.get(key);
    if (cell) cell.push(state);
    else cells.set(key, [state]);
  }

  const pool: RankedCandidate[] = [];
  let sequence = 0;
  let coLocatedPairsExcluded = 0;

  const offer = (candidate: ConjunctionCandidate): void => {
    pool.push({ candidate, order: sequence++ });
    if (pool.length <= REFINEMENT_POOL_SIZE) return;
    pool.sort((a, b) => a.candidate.distanceKm - b.candidate.distanceKm || a.order - b.order);
    pool.length = REFINEMENT_POOL_SIZE;
  };

  const measure = (a: State, b: State): void => {
    const distance = Math.hypot(a.ecf.x - b.ecf.x, a.ecf.y - b.ecf.y, a.ecf.z - b.ecf.z);
    if (distance > thresholdKm) return;
    const relative: EciVec3<number> = {
      x: a.velocity.x - b.velocity.x,
      y: a.velocity.y - b.velocity.y,
      z: a.velocity.z - b.velocity.z,
    };
    const relativeSpeedKmS = magnitude(relative);
    if (isCoLocated(a, b, relativeSpeedKmS)) {
      coLocatedPairsExcluded++;
      return;
    }
    offer({
      noradA: a.object.noradId,
      noradB: b.object.noradId,
      nameA: a.object.name,
      nameB: b.object.name,
      typeA: a.object.objectType,
      typeB: b.object.objectType,
      distanceKm: distance,
      relativeSpeedKmS,
      minDistanceKm: distance,
      minTime: time.toISOString(),
      time: time.toISOString(),
    });
  };

  for (let index = 0; index < states.length; index++) {
    const state = states[index];
    for (let inner = index + 1; inner < states.length; inner++) {
      const other = states[inner];
      if (
        other.cellX === state.cellX &&
        other.cellY === state.cellY &&
        other.cellZ === state.cellZ
      ) {
        measure(state, other);
      }
    }
    for (const [dx, dy, dz] of FORWARD_OFFSETS) {
      const neighbors =
        cells.get(cellKey(state.cellX + dx, state.cellY + dy, state.cellZ + dz)) ?? [];
      for (const other of neighbors) measure(state, other);
    }
  }

  pool.sort((a, b) => a.candidate.distanceKm - b.candidate.distanceKm || a.order - b.order);
  const candidates = pool.map((entry) => entry.candidate);
  const statesById = new Map(states.map((state) => [state.object.noradId, state]));
  const refinementFrames = Array.from({ length: REFINEMENT_OFFSETS * 2 + 1 }, (_, index) => {
    const sampleTime = new Date(time.getTime() + (index - REFINEMENT_OFFSETS) * 60_000);
    return { sampleTime, gmst: gstime(sampleTime) };
  });

  for (const candidate of candidates) {
    const a = statesById.get(candidate.noradA);
    const b = statesById.get(candidate.noradB);
    if (!a || !b) continue;
    for (const frame of refinementFrames) {
      const resultA = propagate(a.satrec, frame.sampleTime);
      const resultB = propagate(b.satrec, frame.sampleTime);
      if (!finiteVector(resultA?.position) || !finiteVector(resultB?.position)) continue;
      const distance = ecfDistance(resultA.position, resultB.position, frame.gmst);
      if (distance < candidate.minDistanceKm) {
        candidate.minDistanceKm = distance;
        candidate.minTime = frame.sampleTime.toISOString();
        if (finiteVector(resultA.velocity) && finiteVector(resultB.velocity)) {
          candidate.relativeSpeedKmS = magnitude({
            x: resultA.velocity.x - resultB.velocity.x,
            y: resultA.velocity.y - resultB.velocity.y,
            z: resultA.velocity.z - resultB.velocity.z,
          });
        }
      }
    }
  }
  candidates.sort((a, b) => a.minDistanceKm - b.minDistanceKm);
  return {
    candidates: candidates.slice(0, limit),
    screened: states.length,
    windowMinutes: REFINEMENT_OFFSETS,
    coLocatedPairsExcluded,
  };
}
