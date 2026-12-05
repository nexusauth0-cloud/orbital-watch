import { NextResponse } from "next/server";
import { DatabaseUnavailableError, SyncAlreadyRunningError } from "@/lib/data/errors";
import { synchronizeCatalogue } from "@/lib/data/sync";
import { isSyncRunning } from "@/lib/data/sync-lock";
import { verifySyncToken } from "@/lib/sync-token";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

function isAuthorized(request: Request): boolean {
  const appKey = process.env.ORBITAL_WATCH_SYNC_KEY;
  const cronSecret = process.env.CRON_SECRET;
  if (!appKey && !cronSecret) return false;

  const headerKey = request.headers.get("x-orbital-watch-sync-key");
  const shortLivedToken = request.headers.get("x-orbital-watch-sync-token");
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  return Boolean(
    (appKey && (headerKey === appKey || bearer === appKey || verifySyncToken(shortLivedToken))) ||
      (cronSecret && bearer === cronSecret),
  );
}

async function runSync(request: Request, trigger: "cron" | "manual") {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    if (await isSyncRunning()) {
      return NextResponse.json(
        { ok: false, error: "A synchronization is already running" },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
  } catch {
    // The synchronization call below reports database failures with a precise status.
  }

  try {
    const result = await synchronizeCatalogue();
    return NextResponse.json(
      {
        ok: true,
        trigger,
        generatedAt: result.generatedAt,
        durationMs: result.durationMs,
        status: result.status,
        objectCount: result.objectCount,
        newObjects: result.newObjects,
        updatedElements: result.updatedElements,
        failedGroups: result.failedGroups,
        degradedGroups: result.degradedGroups,
        completeness: result.completeness,
        providers: result.providers,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof SyncAlreadyRunningError) {
      return NextResponse.json(
        { ok: false, error: "A synchronization is already running" },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { ok: false, error: "Database unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message.slice(0, 200) : "Synchronization failed" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}

/** Vercel Cron invokes cron paths with GET; the bearer secret is checked identically. */
export async function GET(request: Request) {
  return runSync(request, "cron");
}

/** Manual and short-lived-token synchronization. */
export async function POST(request: Request) {
  return runSync(request, "manual");
}
