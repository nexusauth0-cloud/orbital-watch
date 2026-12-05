import { gpRecordSchema, type GpRecord } from "@/lib/providers/schema";

export interface GpPayload {
  records: GpRecord[];
  rejected: number;
  duplicates: number;
  total: number;
}

export interface SatcatRecord {
  OBJECT_NAME: string;
  OBJECT_ID: string;
  NORAD_CAT_ID: number;
  OBJECT_TYPE: string;
  OPS_STATUS_CODE: string;
  OWNER: string;
  LAUNCH_DATE: string;
  LAUNCH_SITE: string;
  DECAY_DATE: string;
  PERIOD: string;
  INCLINATION: string;
  APOGEE: string;
  PERIGEE: string;
  RCS: string;
  DATA_STATUS_CODE: string;
  ORBIT_CENTER: string;
  ORBIT_TYPE: string;
}

/** RFC 4180-style parser with support for quoted commas, quotes, and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) rows.push([...row, cell.replace(/\r$/, "")]);
  return rows;
}

function numberOr(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  return Number(value);
}

function optionalNumber(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  return Number(value);
}

/**
 * CelesTrak's CSV format uses the same OMM field names as JSON but is roughly
 * one third of the size. Parsing it avoids the provider's JSON truncation on
 * the large `active` group.
 */
export function parseGpCsv(text: string): GpPayload {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  if (rows.length === 0) throw new Error("GP CSV response was empty");
  const header = rows[0].map((value) => value.trim().toUpperCase());
  const required = [
    "OBJECT_NAME",
    "OBJECT_ID",
    "EPOCH",
    "MEAN_MOTION",
    "ECCENTRICITY",
    "INCLINATION",
    "RA_OF_ASC_NODE",
    "ARG_OF_PERICENTER",
    "MEAN_ANOMALY",
    "NORAD_CAT_ID",
    "ELEMENT_SET_NO",
    "BSTAR",
    "MEAN_MOTION_DOT",
    "MEAN_MOTION_DDOT",
  ];
  if (!required.every((key) => header.includes(key))) {
    throw new Error("GP CSV response had an unexpected schema");
  }
  if (rows.length < 2) throw new Error("GP CSV response was empty");

  const records: GpRecord[] = [];
  const seen = new Set<number>();
  let rejected = 0;
  let duplicates = 0;
  for (const cells of rows.slice(1)) {
    if (cells.length === 1 && cells[0].trim() === "") continue;
    const raw = Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ""]));
    const candidate = {
      OBJECT_NAME: raw.OBJECT_NAME?.trim() || `OBJECT ${raw.NORAD_CAT_ID ?? ""}`.trim(),
      OBJECT_ID: raw.OBJECT_ID ?? "",
      EPOCH: raw.EPOCH ?? "",
      MEAN_MOTION: numberOr(raw.MEAN_MOTION, Number.NaN),
      ECCENTRICITY: numberOr(raw.ECCENTRICITY, Number.NaN),
      INCLINATION: numberOr(raw.INCLINATION, Number.NaN),
      RA_OF_ASC_NODE: numberOr(raw.RA_OF_ASC_NODE, Number.NaN),
      ARG_OF_PERICENTER: numberOr(raw.ARG_OF_PERICENTER, Number.NaN),
      MEAN_ANOMALY: numberOr(raw.MEAN_ANOMALY, Number.NaN),
      EPHEMERIS_TYPE: numberOr(raw.EPHEMERIS_TYPE, 0),
      CLASSIFICATION_TYPE: raw.CLASSIFICATION_TYPE?.trim() || "U",
      NORAD_CAT_ID: numberOr(raw.NORAD_CAT_ID, Number.NaN),
      ELEMENT_SET_NO: numberOr(raw.ELEMENT_SET_NO, 0),
      REV_AT_EPOCH: optionalNumber(raw.REV_AT_EPOCH),
      BSTAR: numberOr(raw.BSTAR, 0),
      MEAN_MOTION_DOT: numberOr(raw.MEAN_MOTION_DOT, 0),
      MEAN_MOTION_DDOT: numberOr(raw.MEAN_MOTION_DDOT, 0),
    };
    const parsed = gpRecordSchema.safeParse(candidate);
    if (!parsed.success) {
      rejected++;
      continue;
    }
    if (seen.has(parsed.data.NORAD_CAT_ID)) {
      duplicates++;
      rejected++;
      continue;
    }
    seen.add(parsed.data.NORAD_CAT_ID);
    records.push(parsed.data);
  }
  if (records.length === 0) throw new Error("GP CSV response contained no valid records");
  return { records, rejected, duplicates, total: rows.length - 1 };
}

export function parseSatcatCsv(text: string): SatcatRecord[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) throw new Error("SATCAT response was empty");
  const header = rows[0].map((value) => value.trim().toUpperCase());
  const required = ["NORAD_CAT_ID", "OBJECT_TYPE"];
  if (!required.every((key) => header.includes(key))) {
    throw new Error("SATCAT response had an unexpected schema");
  }
  const records: SatcatRecord[] = [];
  for (const cells of rows.slice(1)) {
    const raw = Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ""]));
    const id = Number(raw.NORAD_CAT_ID);
    if (!Number.isInteger(id) || id <= 0) continue;
    records.push({
      OBJECT_NAME: raw.OBJECT_NAME ?? "",
      OBJECT_ID: raw.OBJECT_ID ?? "",
      NORAD_CAT_ID: id,
      OBJECT_TYPE: raw.OBJECT_TYPE ?? "",
      OPS_STATUS_CODE: raw.OPS_STATUS_CODE ?? "",
      OWNER: raw.OWNER ?? "",
      LAUNCH_DATE: raw.LAUNCH_DATE ?? "",
      LAUNCH_SITE: raw.LAUNCH_SITE ?? "",
      DECAY_DATE: raw.DECAY_DATE ?? "",
      PERIOD: raw.PERIOD ?? "",
      INCLINATION: raw.INCLINATION ?? "",
      APOGEE: raw.APOGEE ?? "",
      PERIGEE: raw.PERIGEE ?? "",
      RCS: raw.RCS ?? "",
      DATA_STATUS_CODE: raw.DATA_STATUS_CODE ?? "",
      ORBIT_CENTER: raw.ORBIT_CENTER ?? "",
      ORBIT_TYPE: raw.ORBIT_TYPE ?? "",
    });
  }
  if (records.length === 0) throw new Error("SATCAT response contained no valid records");
  return records;
}
