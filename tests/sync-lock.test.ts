import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  pooledQuery,
  directConnect,
  directQuery,
  directEnd,
  acquireMock,
  releaseMock,
  isHeldMock,
} = vi.hoisted(() => ({
  pooledQuery: vi.fn(),
  directConnect: vi.fn(),
  directQuery: vi.fn(),
  directEnd: vi.fn(),
  acquireMock: vi.fn(),
  releaseMock: vi.fn(),
  isHeldMock: vi.fn(),
}));

vi.mock("pg", () => ({
  Client: class {
    connect = directConnect;
    query = directQuery;
    end = directEnd;
  },
}));

vi.mock("@/lib/data/db/pool", () => ({
  query: pooledQuery,
  queryOne: vi.fn(),
  withTransaction: vi.fn(),
}));

vi.mock("@/lib/data/db/connection", () => ({
  connectionConfig: vi.fn(async (_url: string, _app: string, searchPath?: string) => ({
    host: "db.example",
    user: "app",
    database: "app",
    port: 5432,
    options: searchPath ? `-c search_path=${searchPath}` : undefined,
  })),
}));

vi.mock("@/lib/env", () => ({
  readServerEnv: () => ({
    DATABASE_URL: "postgres://pool.example/app",
    DATABASE_URL_UNPOOLED: "postgres://direct.example/app",
    PG_SCHEMA: "preview",
  }),
}));

vi.mock("@/lib/data/repositories", () => ({
  getSyncLockRepository: () => ({
    acquire: acquireMock,
    release: releaseMock,
    isHeld: isHeldMock,
  }),
}));

import { SyncAlreadyRunningError } from "@/lib/data/errors";
import { PostgresSyncLockRepository } from "@/lib/data/repositories/postgres";
import { isSyncRunning, withSyncLock } from "@/lib/data/sync-lock";

describe("synchronization lease", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pooledQuery.mockResolvedValue({ rows: [] });
    directConnect.mockResolvedValue(undefined);
    directQuery.mockResolvedValue({ rows: [] });
    directEnd.mockResolvedValue(undefined);
    acquireMock.mockResolvedValue("token");
    releaseMock.mockResolvedValue(undefined);
    isHeldMock.mockResolvedValue(false);
  });

  it("retries an owner-scoped release on a direct client after a pool timeout", async () => {
    pooledQuery.mockRejectedValueOnce(new Error("Query read timeout"));

    await new PostgresSyncLockRepository().release("catalogue-sync", "owner-token");

    expect(directConnect).toHaveBeenCalledOnce();
    expect(directQuery).toHaveBeenCalledWith("SELECT set_config('search_path', $1, false)", [
      "preview,public",
    ]);
    expect(directQuery).toHaveBeenCalledWith(
      "DELETE FROM sync_locks WHERE name = $1 AND owner_token = $2",
      ["catalogue-sync", "owner-token"],
    );
    expect(directEnd).toHaveBeenCalledOnce();
  });

  it("leaves expiry as the final recovery path when cleanup cannot reach the database", async () => {
    pooledQuery.mockRejectedValueOnce(new Error("Query read timeout"));
    directQuery.mockRejectedValueOnce(new Error("Query read timeout"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(
      new PostgresSyncLockRepository().release("catalogue-sync", "owner-token"),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();

    warn.mockRestore();
  });

  it("does not mask a successful task when release fails", async () => {
    releaseMock.mockRejectedValueOnce(new Error("cleanup unavailable"));

    await expect(withSyncLock(async () => "done")).resolves.toBe("done");
    expect(releaseMock).toHaveBeenCalledWith("catalogue-sync", "token");
  });

  it("rejects a concurrent sync and restores status after the first run", async () => {
    let finish!: () => void;
    const first = withSyncLock(
      () =>
        new Promise<string>((resolve) => {
          finish = () => resolve("first");
        }),
    );

    await expect(withSyncLock(async () => "second")).rejects.toBeInstanceOf(
      SyncAlreadyRunningError,
    );
    await expect(isSyncRunning()).resolves.toBe(true);

    finish();
    await expect(first).resolves.toBe("first");
    await expect(isSyncRunning()).resolves.toBe(false);
    expect(isHeldMock).toHaveBeenCalledWith("catalogue-sync");
  });
});
