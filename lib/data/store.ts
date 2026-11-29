import { promises as fs } from "node:fs";
import path from "node:path";
import type { CatalogSnapshot } from "@/lib/types";

function dataDir(): string {
  // Static subfolder keeps bundler tracing scoped and avoids tracing all sources.
  return path.join(process.cwd(), ".data");
}

function snapshotPath(): string {
  return path.join(dataDir(), "catalogue.json");
}

function historyPath(): string {
  return path.join(dataDir(), "sync-history.jsonl");
}

export async function readSnapshot(): Promise<CatalogSnapshot | null> {
  try {
    const raw = await fs.readFile(snapshotPath(), "utf8");
    const parsed = JSON.parse(raw) as CatalogSnapshot;
    if (parsed.version !== 1 || !Array.isArray(parsed.objects)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeSnapshot(snapshot: CatalogSnapshot): Promise<void> {
  const temp = `${snapshotPath()}.${process.pid}.tmp`;
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(temp, JSON.stringify(snapshot), "utf8");
  await fs.rename(temp, snapshotPath());
}

export interface HistoryPoint {
  at: string;
  publishedCatalogueCount: number | null;
  objectsWithElements: number;
  byType: Record<string, number>;
}

export async function appendHistory(point: HistoryPoint): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.appendFile(historyPath(), `${JSON.stringify(point)}\n`, "utf8");
}

export async function readHistory(): Promise<HistoryPoint[]> {
  try {
    const raw = await fs.readFile(historyPath(), "utf8");
    return raw
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as HistoryPoint];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

/** Serializes syncs within a single server process. */
let syncInFlight: Promise<unknown> | null = null;

export function withSyncLock<T>(task: () => Promise<T>): Promise<T> {
  if (syncInFlight) return syncInFlight as Promise<T>;
  const running = task().finally(() => {
    syncInFlight = null;
  }) as Promise<T>;
  syncInFlight = running;
  return running;
}

export function isSyncRunning(): boolean {
  return syncInFlight !== null;
}
