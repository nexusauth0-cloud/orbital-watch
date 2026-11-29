/** Server-side configuration. Never import this module from client components. */
import { refreshHours } from "@/lib/env";

export const CONFIG = {
  provider: {
    baseUrl: "https://celestrak.org",
    userAgent: "OrbitalWatch/0.1 (public catalogue research; contact: local-development)",
    timeoutMs: 30_000,
    maxAttempts: 2,
    retryDelayMs: 1_500,
    /** CelesTrak rate-limits repeated downloads of unchanged GP groups; default to daily. */
    get refreshHours() {
      return refreshHours();
    },
    /** Bounded fan-out keeps a daily sync inside a serverless function budget. */
    concurrency: 4,
  },
  /** Maximum number of NORAD IDs accepted by the batch propagation endpoint. */
  maxBatchIds: 600,
  maxPageSize: 100,
  /** Globe views request bounded summaries rather than the full catalogue. */
  globeSummaryLimit: 600,
  trackerSummaryLimit: 4_000,
  /** Upper bound for the whole-catalogue conjunction screen. */
  conjunctionScreenLimit: 20_000,
  /** Distributed sync lease; comfortably longer than the route's max duration. */
  syncLeaseMs: 15 * 60_000,
} as const;

export const GP_GROUPS = [
  "active",
  "stations",
  "last-30-days",
  "geo",
  "visual",
  "science",
  "weather",
  "cubesat",
  "analyst",
  "starlink",
  "oneweb",
  "iridium-33-debris",
  "cosmos-2251-debris",
  "fengyun-1c-debris",
  "cosmos-1408-debris",
] as const;

export type GpGroup = (typeof GP_GROUPS)[number];

export function isValidGroup(value: string): value is GpGroup {
  return (GP_GROUPS as readonly string[]).includes(value);
}
