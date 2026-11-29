/** Server-side configuration. Never import this module from client components. */

export const CONFIG = {
  provider: {
    baseUrl: "https://celestrak.org",
    userAgent: "OrbitalWatch/0.1 (public catalogue research; contact: local-development)",
    timeoutMs: 30_000,
    maxAttempts: 2,
    retryDelayMs: 1_500,
    /** CelesTrak rate-limits repeated downloads of unchanged GP groups; default to daily. */
    refreshHours: Number(process.env.ORBITAL_WATCH_REFRESH_HOURS ?? 24),
  },
  /** Maximum number of NORAD IDs accepted by the batch propagation endpoint. */
  maxBatchIds: 600,
  maxPageSize: 100,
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
