import { z } from "zod";

/**
 * Server-only environment contract. Values are read lazily so builds and unit
 * tests do not fail merely because a local database URL is absent.
 */
const serverEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((value) => /^postgres(ql)?:\/\//i.test(value), "DATABASE_URL must be a PostgreSQL connection string"),
  DATABASE_URL_UNPOOLED: z
    .string()
    .min(1)
    .refine((value) => /^postgres(ql)?:\/\//i.test(value), "DATABASE_URL_UNPOOLED must be a PostgreSQL connection string")
    .optional(),
  PG_SCHEMA: z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "PG_SCHEMA must be a simple SQL identifier")
    .default("public"),
  ORBITAL_WATCH_REFRESH_HOURS: z.coerce.number().finite().min(1).max(720).default(24),
  ORBITAL_WATCH_SYNC_KEY: z.string().min(16).optional(),
  CRON_SECRET: z.string().min(16).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function readServerEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid server environment: ${details}`);
  }
  return parsed.data;
}

/** Non-throwing accessor for display-only configuration. */
export function refreshHours(): number {
  const value = Number(process.env.ORBITAL_WATCH_REFRESH_HOURS ?? 24);
  return Number.isFinite(value) && value >= 1 && value <= 720 ? value : 24;
}

/** Returns true when both the app key and scheduler secret are configured consistently. */
export function cronAuthConfigured(): boolean {
  const key = process.env.ORBITAL_WATCH_SYNC_KEY;
  const cron = process.env.CRON_SECRET;
  return Boolean(key && cron && key === cron);
}
