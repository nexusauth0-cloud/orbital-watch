import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { connectionConfig } from "@/lib/data/db/connection";
import { DatabaseUnavailableError } from "@/lib/data/errors";
import { readServerEnv } from "@/lib/env";

interface PoolState {
  pool: Pool;
}

let poolPromise: Promise<PoolState> | null = null;

/** Lazily created, bounded pool. Serverless instances share the Neon pooler. */
export function getPool(): Promise<PoolState> {
  if (!poolPromise) {
    poolPromise = (async () => {
      let env;
      try {
        env = readServerEnv();
      } catch {
        throw new DatabaseUnavailableError("Database is not configured");
      }
      const config = await connectionConfig(env.DATABASE_URL, "orbital-watch");
      const pool = new Pool({
        ...config,
        max: 10,
        min: 0,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 15_000,
        query_timeout: 30_000,
        statement_timeout: 30_000,
        allowExitOnIdle: true,
      });
      // Prevent an unhandled pool error from crashing a serverless invocation.
      pool.on("error", () => {
        // Swallowed intentionally: individual queries surface their own errors.
      });
      return { pool };
    })().catch((error) => {
      poolPromise = null;
      throw error;
    });
  }
  return poolPromise;
}

async function acquire(): Promise<{ client: PoolClient; release: () => void }> {
  const state = await getPool();
  // Resolve the schema at call time. Dev servers can compile separate route
  // chunks with different cached environments; caching a search path on the
  // pool would let one route silently read another environment's tables.
  const searchPath = `${readServerEnv().PG_SCHEMA},public`;
  const client = await state.pool.connect();
  try {
    // Neon's pooler ignores startup `options`; set the search path in-session.
    await client.query("SELECT set_config('search_path', $1, false)", [searchPath]);
    return { client, release: () => client.release() };
  } catch (error) {
    client.release(error instanceof Error ? error : undefined);
    throw error;
  }
}

function assertTestFailure(): void {
  // Development-only switch used by isolated browser failure-path checks.
  if (process.env.NODE_ENV !== "production" && process.env.ORBITAL_WATCH_TEST_DB_FAILURE === "1") {
    throw new DatabaseUnavailableError();
  }
}

function databaseError(error: unknown, statement?: string): DatabaseUnavailableError {
  if (error instanceof DatabaseUnavailableError) return error;
  // Log only error metadata and the statement shape. Connection strings,
  // parameters, and row values are deliberately excluded so operational logs
  // cannot leak secrets or catalogue data.
  const cause = error as { code?: unknown; message?: unknown; name?: unknown };
  console.error("[orbital-watch] database error", {
    name: typeof cause.name === "string" ? cause.name.slice(0, 80) : undefined,
    code: typeof cause.code === "string" ? cause.code.slice(0, 40) : undefined,
    message: typeof cause.message === "string" ? cause.message.slice(0, 200) : undefined,
    statement: statement?.replace(/\s+/g, " ").trim().slice(0, 160),
  });
  const wrapped = new DatabaseUnavailableError();
  wrapped.cause = error;
  return wrapped;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  assertTestFailure();
  let connection: Awaited<ReturnType<typeof acquire>> | null = null;
  try {
    connection = await acquire();
    return await connection.client.query<T>(text, params as unknown[]);
  } catch (error) {
    throw databaseError(error, text);
  } finally {
    connection?.release();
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
  let connection: Awaited<ReturnType<typeof acquire>> | null = null;
  try {
    connection = await acquire();
    await connection.client.query("BEGIN");
    const result = await task({
      query: <R extends QueryResultRow = QueryResultRow>(
        text: string,
        params: readonly unknown[] = [],
      ) => connection!.client.query<R>(text, params as unknown[]),
    });
    await connection.client.query("COMMIT");
    return result;
  } catch (error) {
    if (connection) {
      try {
        await connection.client.query("ROLLBACK");
      } catch {
        // The connection may already be broken; the original error is more useful.
      }
    }
    throw databaseError(error);
  } finally {
    connection?.release();
  }
}
