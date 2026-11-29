import { z } from "zod";
import type { CatalogSnapshot, OrbitalObject } from "@/lib/types";
import { CONFIG } from "@/lib/config";

const sortFields = [
  "noradId",
  "name",
  "objectType",
  "altitude",
  "inclination",
  "period",
  "epoch",
  "apogee",
  "perigee",
] as const;

export const catalogQuerySchema = z.object({
  q: z.string().max(120).optional(),
  type: z.enum(["PAYLOAD", "ROCKET_BODY", "DEBRIS", "UNKNOWN"]).optional(),
  orbit: z.enum(["LEO", "MEO", "GEO", "HEO", "OTHER"]).optional(),
  minAltitude: z.coerce.number().finite().min(-200).max(100_000).optional(),
  maxAltitude: z.coerce.number().finite().min(-200).max(100_000).optional(),
  sort: z.enum(sortFields).default("noradId"),
  order: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(CONFIG.maxPageSize).default(25),
});

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

function sortValue(object: OrbitalObject, field: CatalogQuery["sort"]): string | number | null {
  switch (field) {
    case "noradId":
      return object.noradId;
    case "name":
      return object.name.toLowerCase();
    case "objectType":
      return object.objectType;
    case "altitude":
      return object.derived?.meanAltitudeKm ?? null;
    case "inclination":
      return object.elements?.inclination ?? null;
    case "period":
      return object.derived?.periodMinutes ?? null;
    case "epoch":
      return object.elements?.epoch ? Date.parse(object.elements.epoch) : null;
    case "apogee":
      return object.derived?.apogeeKm ?? null;
    case "perigee":
      return object.derived?.perigeeKm ?? null;
  }
}

export function queryCatalog(
  snapshot: CatalogSnapshot,
  query: CatalogQuery,
): { items: OrbitalObject[]; total: number; page: number; limit: number } {
  const needle = query.q?.trim().toLowerCase() ?? "";
  const numericNeedle = /^\d{1,6}$/.test(needle) ? Number(needle) : null;

  const filtered = snapshot.objects.filter((object) => {
    if (query.type && object.objectType !== query.type) return false;
    if (query.orbit && object.derived?.orbitClass !== query.orbit) return false;
    const altitude = object.derived?.meanAltitudeKm;
    if (query.minAltitude !== undefined && (altitude === undefined || altitude < query.minAltitude)) {
      return false;
    }
    if (query.maxAltitude !== undefined && (altitude === undefined || altitude > query.maxAltitude)) {
      return false;
    }
    if (needle) {
      const nameMatch = object.name.toLowerCase().includes(needle);
      const idMatch = numericNeedle !== null && object.noradId === numericNeedle;
      const intlMatch = object.internationalDesignator?.toLowerCase().includes(needle) ?? false;
      if (!nameMatch && !idMatch && !intlMatch) return false;
    }
    return true;
  });

  const multiplier = query.order === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    const av = sortValue(a, query.sort);
    const bv = sortValue(b, query.sort);
    // Missing values are always last, independent of sort direction.
    if (av === null && bv === null) return a.noradId - b.noradId;
    if (av === null) return 1;
    if (bv === null) return -1;
    if (typeof av === "string" && typeof bv === "string") {
      return av.localeCompare(bv) * multiplier || a.noradId - b.noradId;
    }
    return ((av as number) - (bv as number)) * multiplier || a.noradId - b.noradId;
  });

  const start = (query.page - 1) * query.limit;
  return {
    items: filtered.slice(start, start + query.limit),
    total: filtered.length,
    page: query.page,
    limit: query.limit,
  };
}
