import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { connectionConfig } from "@/lib/data/db/connection";
import { DatabaseUnavailableError } from "@/lib/data/errors";
import { readServerEnv } from "@/lib/env";

interface PoolState {
  pool: Pool;
  searchPath: string;
}

let poolPromise: Promise<PoolState> | null = null;
const preparedClients = new WeakSet<PoolClient>();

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
        max: 3,
        min: 0,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 5_000,
        allowExitOnIdle: true,
      });
      // Prevent an unhandled pool error from crashing a serverless invocation.
      pool.on("error", () => {
        // Swallowed intentionally: individual queries surface their own errors.
      });
      return { pool, searchPath: `${env.PG_SCHEMA},public` };
    })().catch((error) => {
      poolPromise = null;
      throw error;
    });
  }
  return poolPromise;
}

async function acquire(): Promise<{ client: PoolClient; release: () => void }> {
  const state = await getPool();
  const client = await state.pool.connect();
  try {
    if (!preparedClients.has(client)) {
      // Neon's pooler ignores startup `options`; set the search path in-session.
      await client.query("SELECT set_config('search_path', $1, false)", [state.searchPath]);
      preparedClients.add(client);
    }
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
  let connection: Awaited<ReturnType<typeof acquire>> | null = null;
  try {
    connection = await acquire();
    return await connection.client.query<T>(text, params as unknown[]);
  } catch (error) {
    throw databaseError(error);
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
