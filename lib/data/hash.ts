import { createHash } from "node:crypto";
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
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
}
