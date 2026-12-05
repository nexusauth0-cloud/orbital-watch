/** Server-side configuration. Never import this module from client components. */
import { refreshHours } from "@/lib/env";

export const CONFIG = {
  provider: {
    baseUrl: "https://celestrak.org",
    userAgent: "OrbitalWatch/0.1 (public catalogue research; contact: local-development)",
    timeoutMs: 30_000,
    /** Hard per-request deadline; a slow body must not consume the whole function. */
    requestDeadlineMs: 75_000,
    satcatDeadlineMs: 150_000,
    /** Leave headroom under Vercel Hobby's 300s function limit for DB writes. */
    syncBudgetMs: 240_000,
    maxAttempts: 2,
    retryDelayMs: 1_000,
    /**
     * CelesTrak updates GP data roughly every two hours and rate-limits repeated
     * downloads. Six hours lets a daily cron fetch fresh data while keeping
     * manual syncs from re-downloading unchanged files.
     */
    get refreshHours() {
      return refreshHours();
    },
    /** SATCAT changes slowly and is much larger than a GP group. */
    satcatRefreshHours: 24,
    /** Bounded fan-out keeps a daily sync inside a serverless function budget. */
    concurrency: 5,
  },
  /** Maximum number of NORAD IDs accepted by the batch propagation endpoint. */
  maxBatchIds: 600,
  maxPageSize: 100,
  /** Globe views request bounded summaries rather than the full catalogue. */
  globeSummaryLimit: 600,
  trackerSummaryLimit: 4_000,
  /** Upper bound for the whole-catalogue conjunction screen. */
  conjunctionScreenLimit: 20_000,
  /** Catalogue age after which the health endpoint reports stale data. */
  catalogueStaleHours: 48,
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

/**
 * Groups fetched on every sync. `active` already contains the station,
 * constellation, GEO, visual, science, weather and cubesat subsets, so those
 * are only fetched as a fallback when `active` is unavailable.
 */
export const PRIMARY_GP_GROUPS = [
  "active",
  "last-30-days",
  "analyst",
  "iridium-33-debris",
  "cosmos-2251-debris",
  "fengyun-1c-debris",
  "cosmos-1408-debris",
] as const;

export const COVERED_GP_GROUPS = [
  "stations",
  "geo",
  "visual",
  "science",
  "weather",
  "cubesat",
  "starlink",
  "oneweb",
] as const;

/** Covered groups are authoritative only through their primary group. */
export const GP_GROUP_COVERAGE: Readonly<Record<string, string>> = {
  stations: "active",
  geo: "active",
  visual: "active",
  science: "active",
  weather: "active",
  cubesat: "active",
  starlink: "active",
  oneweb: "active",
};

export function isValidGroup(value: string): value is GpGroup {
  return (GP_GROUPS as readonly string[]).includes(value);
}
