import { NextResponse } from "next/server";
import { readHistory, readSnapshot, isSyncRunning } from "@/lib/data/store";
import { computeStats } from "@/lib/data/stats";

export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await readSnapshot();
  const history = await readHistory();
  return NextResponse.json(
    {
      stats: computeStats(snapshot),
      history,
      providers: snapshot?.providers ?? [],
      changes: snapshot?.changes.slice(0, 25) ?? [],
      syncRunning: isSyncRunning(),
      hasSnapshot: snapshot !== null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
