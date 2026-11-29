import { z } from "zod";

export const gpRecordSchema = z.object({
  OBJECT_NAME: z.string(),
  OBJECT_ID: z.string(),
  EPOCH: z.string(),
  MEAN_MOTION: z.number().finite(),
  ECCENTRICITY: z.number().finite().min(0).max(1),
  INCLINATION: z.number().finite(),
  RA_OF_ASC_NODE: z.number().finite(),
  ARG_OF_PERICENTER: z.number().finite(),
  MEAN_ANOMALY: z.number().finite(),
  EPHEMERIS_TYPE: z.number().finite(),
  CLASSIFICATION_TYPE: z.string(),
  NORAD_CAT_ID: z.number().int().positive(),
  ELEMENT_SET_NO: z.number().int(),
  REV_AT_EPOCH: z.number().int().optional().nullable(),
  BSTAR: z.number().finite(),
  MEAN_MOTION_DOT: z.number().finite(),
  MEAN_MOTION_DDOT: z.number().finite(),
});

export type GpRecord = z.infer<typeof gpRecordSchema>;

export function parseGpResponse(body: unknown): { records: GpRecord[]; rejected: number } {
  if (!Array.isArray(body)) {
    throw new Error("CelesTrak GP response was not an array");
  }
  const records: GpRecord[] = [];
  let rejected = 0;
  for (const item of body) {
    const parsed = gpRecordSchema.safeParse(item);
    if (!parsed.success || !Number.isFinite(Date.parse(parsed.data.EPOCH))) {
      rejected++;
      continue;
    }
    records.push(parsed.data);
  }
  if (records.length === 0) {
    throw new Error("CelesTrak GP response contained no valid records");
  }
  return { records, rejected };
}
