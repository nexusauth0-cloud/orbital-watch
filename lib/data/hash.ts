import type { OrbitalObject } from "@/lib/types";

/** Stable content hash; intentionally excludes the per-run `updatedAt` timestamp. */
export function hashOrbitalObject(object: OrbitalObject): string {
  const payload = {
    noradId: object.noradId,
    internationalDesignator: object.internationalDesignator,
    name: object.name,
    objectType: object.objectType,
    sourceObjectType: object.sourceObjectType,
    owner: object.owner,
    launchDate: object.launchDate,
    launchSite: object.launchSite,
    opsStatus: object.opsStatus,
    sourceOpsStatus: object.sourceOpsStatus,
    decayDate: object.decayDate,
    elements: object.elements,
    tle: object.tle,
    derived: object.derived,
    sources: [...object.sources].sort(),
  };
  let hash = 2166136261;
  const text = JSON.stringify(payload);
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
