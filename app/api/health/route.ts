import { NextResponse } from "next/server";
import { CONFIG } from "@/lib/config";
import { getCatalogueRepository } from "@/lib/data/repositories";
import { isSyncRunning } from "@/lib/data/sync-lock";
import { readServerEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Operational health for the catalogue. Returns no credentials or provider
 * response bodies; only counts, timestamps and sanitized error summaries.
 */
export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    const repository = getCatalogueRepository();
    const [stats, state, providers, runs, syncRunning] = await Promise.all([
      repository.getStats(),
      repository.getCurrentState(),
      repository.getProviderRuns(),
      repository.getSyncRuns(5),
      isSyncRunning(),
    ]);

    const lastRun = runs[0] ?? null;
    const lastSyncAt = state?.generatedAt ?? null;
    const parsedLastSync = lastSyncAt ? Date.parse(lastSyncAt) : Number.NaN;
    const ageMs = Number.isFinite(parsedLastSync) ? Math.max(0, Date.now() - parsedLastSync) : null;
    const stale = ageMs === null || ageMs > CONFIG.catalogueStaleHours * 3_600_000;

    const failed = providers.filter((provider) => provider.status === "failed");
    const staleProviders = providers.filter(
      (provider) => provider.status === "stale" || provider.status === "incomplete",
    );
    const notVerified = providers.filter(
      (provider) => provider.status === "not-verified" && provider.failureKind !== "covered",
    );
    const covered = providers.filter((provider) => provider.failureKind === "covered");
    const ok = providers.filter((provider) => provider.status === "ok");

    const warnings: string[] = [];
    if (!state) warnings.push("No catalogue snapshot has been published.");
    if (stale && state) {
      warnings.push(`Catalogue age exceeds ${CONFIG.catalogueStaleHours} hours.`);
    }
    if (failed.length) warnings.push(`${failed.length} provider(s) failed during the last sync.`);
    if (staleProviders.length) {
      warnings.push(`${staleProviders.length} provider(s) served stale or incomplete data.`);
    }
    if (notVerified.length) warnings.push(`${notVerified.length} provider(s) could not be verified.`);

    return NextResponse.json(
      {
        status: !state ? "unavailable" : stale || failed.length ? "degraded" : "ok",
        checkedAt,
        database: "reachable",
        schema: readServerEnv().PG_SCHEMA,
        syncRunning,
        catalogue: {
          size: stats.totalObjects,
          publishedCatalogueCount: stats.publishedCatalogueCount,
          lastSyncAt,
          ageMs,
          ageHours: ageMs === null ? null : Number((ageMs / 3_600_000).toFixed(2)),
          stale,
          staleAfterHours: CONFIG.catalogueStaleHours,
        },
        providers: {
          total: providers.length,
          ok: ok.length,
          stale: staleProviders.filter((provider) => provider.status === "stale").length,
          incomplete: staleProviders.filter((provider) => provider.status === "incomplete").length,
          failed: failed.length,
          notVerified: notVerified.length,
          covered: covered.length,
        },
        lastRun,
        recentRuns: runs,
        warnings,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        checkedAt,
        database: "unreachable",
        syncRunning: false,
        warnings: ["Database unavailable"],
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
