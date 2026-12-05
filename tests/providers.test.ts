import { describe, expect, it } from "vitest";
import { parseCsv, parseGpCsv } from "@/lib/providers/csv";
import {
  parseNotModifiedNotice,
  validateGpPayload,
  type GpPayload,
} from "@/lib/providers/celestrak-client";

const header =
  "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT";

const row = (id: number, name = "TEST OBJECT") =>
  `${name},2026-001A,2026-11-28T21:05:16.896192,15.0,0.001,51.6,10,20,30,0,U,${id},999,1,0.0001,0,0`;

function payload(count: number, rejected = 0, duplicates = 0): GpPayload {
  return {
    records: Array.from({ length: count }, (_, index) => ({ NORAD_CAT_ID: index + 1 }) as never),
    rejected,
    duplicates,
    total: count + rejected,
  };
}

describe("CSV parsing", () => {
  it("parses quoted commas, escaped quotes and CRLF line endings", () => {
    const rows = parseCsv('A,B\r\n"one, two","say ""hi"""\r\n');
    expect(rows).toEqual([
      ["A", "B"],
      ["one, two", 'say "hi"'],
    ]);
  });

  it("parses GP CSV and preserves the provider's numeric fields", () => {
    const parsed = parseGpCsv(`\uFEFF${header}\n${row(60001, "ISS (ZARYA)")}\n`);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0].NORAD_CAT_ID).toBe(60001);
    expect(parsed.records[0].OBJECT_NAME).toBe("ISS (ZARYA)");
    expect(parsed.records[0].MEAN_MOTION).toBe(15);
    expect(parsed.total).toBe(1);
  });

  it("rejects malformed rows, counts duplicates, and refuses an empty payload", () => {
    const parsed = parseGpCsv(
      [header, row(60001), "BAD,ROW", row(60001), row(-1)].join("\n"),
    );
    expect(parsed.records).toHaveLength(1);
    expect(parsed.rejected).toBe(3);
    expect(parsed.duplicates).toBe(1);
    expect(() => parseGpCsv(`${header}\n`)).toThrow(/empty|no valid records/);
    expect(() => parseGpCsv("not,a,gp,file")).toThrow(/unexpected schema/);
  });
});

describe("CelesTrak not-modified classification", () => {
  it("recognizes the documented 403 notice", () => {
    const body =
      "GP data has not updated since your last successful download of GROUP=active at 2026-11-29 09:50:28 UTC.";
    const date = parseNotModifiedNotice(body);
    expect(date?.toISOString()).toBe("2026-11-29T09:50:28.000Z");
  });

  it("does not treat a generic forbidden response as not-modified", () => {
    expect(parseNotModifiedNotice("<html>Forbidden</html>")).toBeUndefined();
  });
});

describe("GP completeness validation", () => {
  it("rejects implausibly small replacements", () => {
    expect(validateGpPayload("active", payload(40), 100)).toMatch(/incomplete replacement/);
    expect(validateGpPayload("active", payload(80), 100)).toBeNull();
  });

  it("rejects responses dominated by invalid or duplicate records", () => {
    expect(validateGpPayload("active", payload(80, 30), null)).toMatch(/invalid/);
    expect(validateGpPayload("active", payload(90, 0, 10), null)).toMatch(/duplicate/);
    expect(validateGpPayload("active", payload(0), null)).toMatch(/no usable records/);
  });
});
