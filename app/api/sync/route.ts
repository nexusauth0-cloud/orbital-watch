import { NextResponse } from "next/server";
import { synchronizeCatalogue } from "@/lib/data/sync";
import { isSyncRunning } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requiredKey = process.env.ORBITAL_WATCH_SYNC_KEY;
  if (requiredKey && request.headers.get("x-orbital-watch-sync-key") !== requiredKey) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (isSyncRunning()) {
    return NextResponse.json({ error: "A synchronization is already running" }, { status: 409 });
  }
  try {
    const result = await synchronizeCatalogue();
    return NextResponse.json({
      ok: true,
      generatedAt: result.snapshot.generatedAt,
      durationMs: result.durationMs,
      objectCount: result.snapshot.objects.length,
      newObjects: result.newObjects,
      updatedElements: result.updatedElements,
      failedGroups: result.failedGroups,
      providers: result.snapshot.providers,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Synchronization failed" },
      { status: 502 },
    );
  }
}
