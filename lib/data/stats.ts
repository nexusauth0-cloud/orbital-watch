import type { CatalogSnapshot, CatalogStats, OrbitalObject } from "@/lib/types";

export function computeStats(snapshot: CatalogSnapshot | null): CatalogStats {
  const empty: CatalogStats = {
    totalObjects: 0,
    cataloguedDebris: 0,
    activePayloads: 0,
    rocketBodies: 0,
    otherObjects: 0,
    withOrbitalData: 0,
    publishedCatalogueCount: null,
    lastSync: null,
    oldestElementEpoch: null,
    newestElementEpoch: null,
  };
  if (!snapshot) return empty;

  let debris = 0;
  let activePayloads = 0;
  let rocketBodies = 0;
  let withElements = 0;
  let oldest = Infinity;
  let newest = -Infinity;

  for (const object of snapshot.objects) {
    if (object.objectType === "DEBRIS") debris++;
    if (object.objectType === "ROCKET_BODY") rocketBodies++;
    if (object.objectType === "PAYLOAD" && object.opsStatus === "OPERATIONAL") activePayloads++;
    if (object.elements) {
      withElements++;
      const t = Date.parse(object.elements.epoch);
      if (Number.isFinite(t)) {
        oldest = Math.min(oldest, t);
        newest = Math.max(newest, t);
      }
    }
  }

  return {
    totalObjects: snapshot.objects.length,
    cataloguedDebris: debris,
    activePayloads,
    rocketBodies,
    otherObjects: Math.max(0, snapshot.objects.length - debris - rocketBodies - activePayloads),
    withOrbitalData: withElements,
    publishedCatalogueCount: snapshot.publishedCatalogueCount,
    lastSync: snapshot.generatedAt,
    oldestElementEpoch: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
    newestElementEpoch: Number.isFinite(newest) ? new Date(newest).toISOString() : null,
  };
}

export interface Distribution {
  label: string;
  value: number;
}

function tally(objects: OrbitalObject[], key: (object: OrbitalObject) => string | null): Distribution[] {
  const counts = new Map<string, number>();
  for (const object of objects) {
    const label = key(object) ?? "UNAVAILABLE";
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

export const ALTITUDE_BANDS = [
  { label: "LEO < 2,000 km", min: -Infinity, max: 2_000 },
  { label: "2,000–8,000 km", min: 2_000, max: 8_000 },
  { label: "8,000–20,000 km", min: 8_000, max: 20_000 },
  { label: "MEO 20,000–35,000 km", min: 20_000, max: 35_000 },
  { label: "GEO 35,000–36,500 km", min: 35_000, max: 36_500 },
  { label: "HEO > 36,500 km", min: 36_500, max: Infinity },
] as const;

export const INCLINATION_BANDS = [
  { label: "0–20°", min: 0, max: 20 },
  { label: "20–45°", min: 20, max: 45 },
  { label: "45–70°", min: 45, max: 70 },
  { label: "70–90°", min: 70, max: 90 },
  { label: "90–110°", min: 90, max: 110 },
  { label: "110–180°", min: 110, max: 180 },
] as const;

export function computeAnalytics(snapshot: CatalogSnapshot | null) {
  const objects = snapshot?.objects ?? [];
  return {
    byType: tally(objects, (object) => object.objectType),
    byOrbitClass: tally(objects, (object) => object.derived?.orbitClass ?? null),
    byOwner: tally(objects.slice(0, 30_000), (object) => object.owner).slice(0, 15),
    byAltitudeBand: ALTITUDE_BANDS.map((band) => ({
      label: band.label,
      value: objects.filter((object) => {
        const alt = object.derived?.meanAltitudeKm;
        return alt !== undefined && alt >= band.min && alt < band.max;
      }).length,
    })),
    byInclinationBand: INCLINATION_BANDS.map((band) => ({
      label: band.label,
      value: objects.filter((object) => {
        const inc = object.elements?.inclination;
        return inc !== undefined && inc >= band.min && inc < band.max;
      }).length,
    })),
    missingElements: objects.filter((object) => !object.elements).length,
  };
}
