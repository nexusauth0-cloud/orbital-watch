import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { DatabaseUnavailableError } from "@/lib/data/errors";
import { readServerEnv } from "@/lib/env";

let pool: Pool | null = null;

function connectionOptions(): {
  connectionString: string;
  ssl?: { rejectUnauthorized: boolean };
  family?: 4;
  options?: string;
} {
  let env;
  try {
    env = readServerEnv();
  } catch {
    throw new DatabaseUnavailableError("Database is not configured");
  }
  const connectionString = env.DATABASE_URL;
  const parsed = new URL(connectionString);
  const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  return {
    connectionString,
    // Neon requires TLS; local Postgres does not. Never disable verification for remote hosts.
    ssl: local ? undefined : { rejectUnauthorized: true },
    // Neon advertises AAAA records that are unreachable from this environment; pin IPv4.
    family: local ? undefined : 4,
    options: `-c search_path=${env.PG_SCHEMA}`,
  };
}

/** Lazily created, bounded pool. Serverless instances share the Neon pooler. */
export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      ...connectionOptions(),
      max: 3,
      min: 0,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      allowExitOnIdle: true,
      application_name: "orbital-watch",
    });
    // Prevent an unhandled pool error from crashing a serverless invocation.
    pool.on("error", () => {
      // Swallowed intentionally: individual queries surface their own errors.
    });
  }
  return pool;
}

function assertTestFailure(): void {
  // Development-only switch used by isolated browser failure-path checks.
  if (process.env.NODE_ENV !== "production" && process.env.ORBITAL_WATCH_TEST_DB_FAILURE === "1") {
    throw new DatabaseUnavailableError();
  }
}

function databaseError(error: unknown): DatabaseUnavailableError {
  if (error instanceof DatabaseUnavailableError) return error;
  const wrapped = new DatabaseUnavailableError();
  wrapped.cause = error;
  return wrapped;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  assertTestFailure();
  try {
    return await getPool().query<T>(text, params as unknown[]);
  } catch (error) {
    throw databaseError(error);
  }
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const result = await query<T>(text, params);
  return result.rows[0] ?? null;
}

export interface TransactionClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<QueryResult<T>>;
}

export async function withTransaction<T>(
  task: (client: TransactionClient) => Promise<T>,
): Promise<T> {
  assertTestFailure();
  let client: PoolClient;
  try {
    client = await getPool().connect();
  } catch (error) {
    throw databaseError(error);
  }
  try {
    await client.query("BEGIN");
    const result = await task({
      query: <R extends QueryResultRow = QueryResultRow>(
        text: string,
        params: readonly unknown[] = [],
      ) => client.query<R>(text, params as unknown[]),
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection may already be broken; the original error is more useful.
    }
    throw databaseError(error);
  } finally {
    client.release();
  }
}
