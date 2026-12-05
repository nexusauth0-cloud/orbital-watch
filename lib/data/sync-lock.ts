import { CONFIG } from "@/lib/config";
import { SyncAlreadyRunningError } from "@/lib/data/errors";
import { getSyncLockRepository } from "@/lib/data/repositories";
import { SYNC_LOCK_NAME, SYNC_LOCK_TTL_MS } from "@/lib/data/repositories/postgres";

/** Fast in-process signal only; cross-instance exclusion is enforced by the DB lease. */
let localInFlight = false;

export async function withSyncLock<T>(task: () => Promise<T>): Promise<T> {
  if (localInFlight) throw new SyncAlreadyRunningError();
  localInFlight = true;
  let token: string | null;
  try {
    token = await getSyncLockRepository().acquire(SYNC_LOCK_NAME, CONFIG.syncLeaseMs ?? SYNC_LOCK_TTL_MS);
  } catch (error) {
    localInFlight = false;
    throw error;
  }
  if (!token) {
    localInFlight = false;
    throw new SyncAlreadyRunningError();
  }
  try {
    return await task();
  } finally {
    try {
      await getSyncLockRepository().release(SYNC_LOCK_NAME, token);
    } catch {
      // Lease cleanup already falls back to a direct connection. Never let a
      // cleanup failure mask the synchronization result; TTL expiry recovers
      // if even that path is unavailable.
    } finally {
      localInFlight = false;
    }
  }
}

export async function isSyncRunning(): Promise<boolean> {
  if (localInFlight) return true;
  try {
    return await getSyncLockRepository().isHeld(SYNC_LOCK_NAME);
  } catch {
    // Status reads must remain useful during a database outage.
    return false;
  }
}
