import {
  eciToEcf,
  eciToGeodetic,
  gstime,
  json2satrec,
  propagate,
  radiansToDegrees,
  type EciVec3,
  type OMMJsonObject,
  type SatRec,
} from "satellite.js";
import type { BatchPosition, OrbitalObject } from "@/lib/types";
import { EARTH_RADIUS_KM } from "@/lib/orbital/elements";

export class PropagationError extends Error {
  constructor(
    message: string,
    readonly noradId: number,
  ) {
    super(message);
    this.name = "PropagationError";
  }
}

/** Creates an SGP4 propagator directly from OMM/GP data (no lossy TLE reformatting). */
export function createSatrec(object: OrbitalObject): SatRec {
  if (!object.elements) {
    throw new PropagationError("No orbital elements available", object.noradId);
  }
  const e = object.elements;
  const omm: OMMJsonObject = {
    OBJECT_NAME: object.name,
    OBJECT_ID: object.internationalDesignator ?? "",
    EPOCH: e.epoch,
    MEAN_MOTION: e.meanMotion,
    ECCENTRICITY: e.eccentricity,
    INCLINATION: e.inclination,
    RA_OF_ASC_NODE: e.raan,
    ARG_OF_PERICENTER: e.argPerigee,
    MEAN_ANOMALY: e.meanAnomaly,
    EPHEMERIS_TYPE: e.ephemerisType === 0 ? 0 : undefined,
    CLASSIFICATION_TYPE: e.classificationType === "C" ? "C" : "U",
    NORAD_CAT_ID: object.noradId,
    ELEMENT_SET_NO: e.elementSetNo ?? 999,
    REV_AT_EPOCH: e.revAtEpoch ?? 0,
    BSTAR: e.bstar,
    MEAN_MOTION_DOT: e.meanMotionDot,
    MEAN_MOTION_DDOT: e.meanMotionDdot,
  };
  try {
    return json2satrec(omm);
  } catch (error) {
    throw new PropagationError(
      error instanceof Error ? error.message : "Invalid orbital elements",
      object.noradId,
    );
  }
}

function magnitude(v: EciVec3<number>): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

/**
 * Estimate the state at a UTC instant. TEME -> ECEF uses GMST; geodetic altitude
 * uses the WGS-84 ellipsoid inside satellite.js. Propagated positions are
 * estimates, not sensor observations.
 */
export function propagateObject(object: OrbitalObject, time: Date): BatchPosition {
  const satrec = createSatrec(object);
  const result = propagate(satrec, time);
  if (!result || !result.position || !result.velocity) {
    throw new PropagationError(`SGP4 propagation failed (error ${satrec.error})`, object.noradId);
  }

  const gmst = gstime(time);
  const ecf = eciToEcf(result.position, gmst);
  const geo = eciToGeodetic(result.position, gmst);

  return {
    noradId: object.noradId,
    x: ecf.x,
    y: ecf.y,
    z: ecf.z,
    latitude: radiansToDegrees(geo.latitude),
    longitude: radiansToDegrees(geo.longitude),
    altitudeKm: geo.height,
    velocityKmS: magnitude(result.velocity),
  };
}

/** Safe variant used by batch endpoints so one bad element set cannot fail a request. */
export function tryPropagate(
  object: OrbitalObject,
  time: Date,
): { ok: true; position: BatchPosition } | { ok: false; reason: string } {
  try {
    return { ok: true, position: propagateObject(object, time) };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Propagation failed",
    };
  }
}

/**
 * Sample a trajectory in TEME and rotate samples into the ECEF frame of each
 * sample time, so the path is Earth-fixed and aligns with the rendered globe.
 */
export function sampleTrajectory(
  object: OrbitalObject,
  from: Date,
  to: Date,
  samples = 180,
): Array<[number, number, number]> {
  const satrec = createSatrec(object);
  const points: Array<[number, number, number]> = [];
  const steps = Math.max(2, Math.min(360, samples));
  for (let i = 0; i <= steps; i++) {
    const time = new Date(from.getTime() + ((to.getTime() - from.getTime()) * i) / steps);
    const result = propagate(satrec, time);
    if (!result?.position) continue;
    const ecf = eciToEcf(result.position, gstime(time));
    points.push([ecf.x / EARTH_RADIUS_KM, ecf.y / EARTH_RADIUS_KM, ecf.z / EARTH_RADIUS_KM]);
  }
  return points;
}
