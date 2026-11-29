import type { SatcatRecord } from "@/lib/providers/celestrak-client";
import type { GpRecord } from "@/lib/providers/schema";
import type { ObjectType, OpsStatus, OrbitalObject } from "@/lib/types";
import { deriveOrbit } from "@/lib/orbital/elements";
import { sanitizeText } from "@/lib/utils";

const DEBRIS_GROUPS = new Set([
  "iridium-33-debris",
  "cosmos-2251-debris",
  "fengyun-1c-debris",
  "cosmos-1408-debris",
]);

/** CelesTrak SATCAT OBJECT_TYPE codes; anything else stays explicitly unknown. */
export function classifySatcatType(code: string | null | undefined): ObjectType {
  switch ((code ?? "").trim().toUpperCase()) {
    case "PAY":
      return "PAYLOAD";
    case "R/B":
    case "RB":
      return "ROCKET_BODY";
    case "DEB":
      return "DEBRIS";
    default:
      return "UNKNOWN";
  }
}

export function mapOpsStatus(code: string | null | undefined): {
  status: OpsStatus;
  source: string | null;
} {
  const raw = sanitizeText(code, 2);
  switch (raw) {
    case "+":
      return { status: "OPERATIONAL", source: raw };
    case "-":
      return { status: "NONOPERATIONAL", source: raw };
    case "P":
      return { status: "PARTIALLY_OPERATIONAL", source: raw };
    case "B":
      return { status: "BACKUP", source: raw };
    case "S":
      return { status: "SPARE", source: raw };
    case "X":
      return { status: "EXTENDED_MISSION", source: raw };
    case "D":
      return { status: "DECAYED", source: raw };
    default:
      return { status: "UNKNOWN", source: raw };
  }
}

export function normalizeEpoch(raw: string): string {
  const trimmed = raw.trim();
  // CelesTrak emits UTC timestamps without a designator.
  const iso = /[Zz]|[+-]\d\d:?\d\d$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
}

export interface GpWithGroup {
  record: GpRecord;
  group: string;
  fetchedAt: string;
}

/** Merge all provider groups by stable NORAD ID, keeping the freshest element set. */
export function normalizeCatalogue(
  gpEntries: GpWithGroup[],
  satcat: SatcatRecord[] | null,
): OrbitalObject[] {
  const satcatById = new Map<number, SatcatRecord>();
  for (const record of satcat ?? []) satcatById.set(record.NORAD_CAT_ID, record);

  const byId = new Map<number, OrbitalObject>();
  for (const { record, group, fetchedAt } of gpEntries) {
    const existing = byId.get(record.NORAD_CAT_ID);
    if (existing) {
      if (!existing.sources.includes(group)) existing.sources.push(group);
      continue;
    }

    const satcatRecord = satcatById.get(record.NORAD_CAT_ID) ?? null;
    const satcatType = satcatRecord ? classifySatcatType(satcatRecord.OBJECT_TYPE) : "UNKNOWN";
    // Group semantics are provider-supplied, not inferred from object names.
    const objectType: ObjectType =
      satcatType !== "UNKNOWN"
        ? satcatType
        : DEBRIS_GROUPS.has(group)
          ? "DEBRIS"
          : "UNKNOWN";
    const epoch = normalizeEpoch(record.EPOCH);
    const elements = {
      epoch,
      meanMotion: record.MEAN_MOTION,
      eccentricity: record.ECCENTRICITY,
      inclination: record.INCLINATION,
      raan: record.RA_OF_ASC_NODE,
      argPerigee: record.ARG_OF_PERICENTER,
      meanAnomaly: record.MEAN_ANOMALY,
      bstar: record.BSTAR,
      meanMotionDot: record.MEAN_MOTION_DOT,
      meanMotionDdot: record.MEAN_MOTION_DDOT,
      ephemerisType: record.EPHEMERIS_TYPE,
      classificationType: sanitizeText(record.CLASSIFICATION_TYPE, 1) ?? "U",
      elementSetNo: record.ELEMENT_SET_NO,
      revAtEpoch: record.REV_AT_EPOCH ?? null,
    };
    const ops = mapOpsStatus(satcatRecord?.OPS_STATUS_CODE);

    byId.set(record.NORAD_CAT_ID, {
      noradId: record.NORAD_CAT_ID,
      internationalDesignator: sanitizeText(record.OBJECT_ID, 24),
      name: sanitizeText(record.OBJECT_NAME, 120) ?? `OBJECT ${record.NORAD_CAT_ID}`,
      objectType,
      sourceObjectType: sanitizeText(satcatRecord?.OBJECT_TYPE, 16),
      owner: sanitizeText(satcatRecord?.OWNER, 80),
      launchDate: sanitizeText(satcatRecord?.LAUNCH_DATE, 10),
      launchSite: sanitizeText(satcatRecord?.LAUNCH_SITE, 16),
      opsStatus: ops.status,
      sourceOpsStatus: ops.source,
      decayDate: sanitizeText(satcatRecord?.DECAY_DATE, 10),
      elements,
      tle: null,
      derived: deriveOrbit(elements),
      sources: [group],
      updatedAt: fetchedAt,
    });
  }

  return Array.from(byId.values()).sort((a, b) => a.noradId - b.noradId);
}
