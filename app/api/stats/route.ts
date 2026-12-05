import { NextResponse } from "next/server";
import { getCatalogueRepository } from "@/lib/data/repositories";
import { isSyncRunning } from "@/lib/data/sync-lock";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const repository = getCatalogueRepository();
    const [stats, history, providers, changes, state, syncRunning, syncRuns] = await Promise.all([
      repository.getStats(),
      repository.getHistory(100),
      repository.getProviderRuns(),
      repository.getChanges(25),
      repository.getCurrentState(),
      isSyncRunning(),
      repository.getSyncRuns(10),
    ]);
    return NextResponse.json(
      {
        stats,
        history,
        providers,
        changes,
        syncRunning,
        syncRuns,
        completeness: syncRuns[0]?.completeness ?? null,
        hasSnapshot: state !== null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
