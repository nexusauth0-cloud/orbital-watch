import type { Metadata } from "next";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Metric } from "@/components/ui/primitives";
import { SyncButton } from "@/components/dashboard/sync-button";
import { CONFIG, GP_GROUPS, PRIMARY_GP_GROUPS } from "@/lib/config";
import { ORBIT_BOUNDARIES } from "@/lib/orbital/elements";
import { loadSettingsData } from "@/lib/data/app-data";
import { DataError } from "@/components/ui/data-error";
import { formatIso, formatNumber } from "@/lib/utils";
import type { ProviderRun } from "@/lib/types";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

function providerLabel(provider: ProviderRun): string {
  return provider.failureKind === "covered" ? "covered" : provider.status;
}

function providerTone(provider: ProviderRun): "neutral" | "signal" | "warn" | "danger" {
  if (provider.failureKind === "covered") return "neutral";
  if (provider.status === "ok") return "signal";
  if (provider.status === "failed") return "danger";
  return "warn";
}

function duration(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
}

function cacheAge(provider: ProviderRun): string {
  if (!provider.cached) return "NO";
  if (provider.cacheAgeMs === null) return "YES";
  const minutes = Math.round(provider.cacheAgeMs / 60_000);
  if (minutes < 60) return `${minutes} m`;
  return `${(minutes / 60).toFixed(1)} h`;
}

export default async function SettingsPage() {
  const { data, error } = await loadSettingsData();
  const { providers, stats, syncRuns } = data;
  const latestRun = syncRuns[0] ?? null;
  const completeness = latestRun?.completeness ?? null;
  const degraded = providers.some(
    (provider) => provider.status !== "ok" && provider.failureKind !== "covered",
  );

  return (
    <div className="space-y-4">
      <div className="border-b border-line pb-4">
        <div className="eyebrow mb-1.5">SYSTEM / CONFIGURATION</div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-50">Data sources and methodology</h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted">
          This page documents the live configuration used by the server. Provider credentials, if added later, remain
          server-side and are never included in the browser bundle.
        </p>
      </div>

      {error ? <DataError message={error} /> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader eyebrow="PROVIDER" title="CelesTrak integration" action={<SyncButton compact />} />
          <PanelBody className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Metric label="Refresh interval" value={`${CONFIG.provider.refreshHours} h`} note="Minimum cache lifetime" />
              <Metric
                label="Primary groups"
                value={`${PRIMARY_GP_GROUPS.length} / ${GP_GROUPS.length}`}
                note="Downloaded groups; subsets are covered"
              />
              <Metric
                label="Provider status"
                value={degraded ? "DEGRADED" : providers.length ? "OK" : "UNSET"}
                note="Last synchronization"
                tone={degraded ? "warn" : providers.length ? "signal" : "default"}
              />
              <Metric label="Records" value={formatNumber(stats.totalObjects)} note="Normalized GP objects" />
            </div>
            <div className="border-t border-line pt-3">
              <div className="eyebrow mb-2">ENDPOINTS</div>
              <div className="space-y-1 font-mono text-[10px] text-slate-400">
                <div>https://celestrak.org/NORAD/elements/gp.php?GROUP=…&amp;FORMAT=csv</div>
                <div>https://celestrak.org/pub/satcat.csv</div>
              </div>
            </div>
            <div className="border-t border-line pt-3">
              <div className="eyebrow mb-2">CONFIGURED GP GROUPS</div>
              <div className="flex flex-wrap gap-1.5">
                {GP_GROUPS.map((group) => {
                  const primary = (PRIMARY_GP_GROUPS as readonly string[]).includes(group);
                  return (
                    <span
                      key={group}
                      className={
                        primary
                          ? "rounded-[3px] border border-accent/40 bg-accent/10 px-2 py-1 font-mono text-[10px] text-accent"
                          : "rounded-[3px] border border-line px-2 py-1 font-mono text-[10px] text-slate-400"
                      }
                    >
                      {group}
                    </span>
                  );
                })}
              </div>
            </div>
            <p className="border-t border-line pt-3 text-[11px] leading-relaxed text-muted">
              CelesTrak&apos;s public GP service offers curated groups, not a complete catalogue download. Debris coverage is
              limited to published special-interest groups. SATCAT supplies classification, owner and launch metadata for
              the entire published catalogue; only objects with GP elements are shown on the globe. Covered subsets are not
              downloaded again because the active group already contains them.
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="METHODOLOGY" title="Orbital classification boundaries" />
          <PanelBody className="space-y-4">
            <div className="space-y-2 text-[11px] leading-relaxed text-slate-400">
              <div><span className="num text-accent">LEO</span> — apogee below {formatNumber(ORBIT_BOUNDARIES.leoApogeeKm)} km.</div>
              <div><span className="num text-accent">MEO</span> — perigee ≥ {formatNumber(ORBIT_BOUNDARIES.leoApogeeKm)} km and apogee below {formatNumber(ORBIT_BOUNDARIES.meoApogeeKm)} km.</div>
              <div><span className="num text-accent">GEO</span> — perigee ≥ {ORBIT_BOUNDARIES.geoPerigeeKm - 300} km, inclination &lt; {ORBIT_BOUNDARIES.geoInclinationDeg}°, eccentricity &lt; {ORBIT_BOUNDARIES.geoEccentricity}.</div>
              <div><span className="num text-accent">HEO</span> — apogee ≥ {formatNumber(ORBIT_BOUNDARIES.meoApogeeKm)} km that is not GEO, or an orbit crossing the LEO/MEO boundary.</div>
              <div><span className="num text-accent">OTHER</span> — no usable orbital elements.</div>
            </div>
            <div className="border-t border-line pt-3">
              <div className="eyebrow mb-2">CALCULATION NOTES</div>
              <ul className="list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-muted">
                <li>SGP4 propagation uses OMM/GP element sets directly via satellite.js; TEME states are rotated to ECEF using GMST.</li>
                <li>Apogee, perigee, semi-major axis, period and mean velocity are two-body estimates from mean motion and eccentricity.</li>
                <li>Guess-free classification: unrecognized SATCAT types remain &ldquo;UNKNOWN&rdquo;; debris groups supply provider-defined debris labels.</li>
                <li>Conjunction screening is geometric screening only. No collision probability is computed because covariance data is unavailable.</li>
              </ul>
            </div>
            <div className="border-t border-line pt-3">
              <div className="eyebrow mb-2">ATTRIBUTION</div>
              <p className="text-[11px] leading-relaxed text-muted">
                Orbital elements and SATCAT metadata: CelesTrak (originating from USSF space surveillance data). Earth
                imagery: NASA Visible Earth, distributed with the three-globe example assets.
              </p>
            </div>
          </PanelBody>
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          eyebrow="SYNC COMPLETENESS"
          title="Last synchronization outcome"
          action={
            latestRun ? (
              <Badge tone={latestRun.status === "ok" ? "signal" : "warn"}>{latestRun.status}</Badge>
            ) : undefined
          }
        />
        <PanelBody>
          {latestRun ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-6">
              <Metric
                label="Groups"
                value={
                  completeness
                    ? `${completeness.groupsSuccessful} / ${completeness.groupsAttempted}`
                    : "—"
                }
                note={completeness ? `${completeness.groupsCovered} covered` : "Attempted / successful"}
              />
              <Metric
                label="Downloaded"
                value={formatNumber(completeness?.recordsDownloaded ?? 0)}
                note={`${formatNumber(completeness?.recordsCached ?? 0)} from cache`}
              />
              <Metric
                label="Validated"
                value={formatNumber(completeness?.recordsValidated ?? 0)}
                note={`${formatNumber(completeness?.recordsInvalid ?? 0)} rejected`}
              />
              <Metric
                label="Inserted"
                value={formatNumber(completeness?.recordsInserted ?? 0)}
                note={`${formatNumber(completeness?.recordsUpdated ?? 0)} updated`}
              />
              <Metric
                label="Removed"
                value={formatNumber(completeness?.recordsRemoved ?? 0)}
                note={`${formatNumber(completeness?.recordsRemovalSkipped ?? 0)} skipped`}
              />
              <Metric
                label="Catalogue"
                value={formatNumber(latestRun.objectCount)}
                note={`${duration(latestRun.durationMs)} · ${formatIso(latestRun.generatedAt)}`}
              />
            </div>
          ) : (
            <div className="py-6 text-center font-mono text-[11px] text-muted">NO SYNCHRONIZATION HAS RUN YET</div>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader eyebrow="PROVIDER RUN LOG" title="Last synchronization detail" />
        <PanelBody className="p-0">
          {providers.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left font-mono text-[10px]">
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className="px-4 py-2 font-normal">SOURCE</th>
                    <th className="px-4 py-2 font-normal">STATUS</th>
                    <th className="px-4 py-2 text-right font-normal">DOWNLOADED</th>
                    <th className="px-4 py-2 text-right font-normal">VALIDATED</th>
                    <th className="px-4 py-2 text-right font-normal">REJECTED</th>
                    <th className="px-4 py-2 font-normal">CACHE</th>
                    <th className="px-4 py-2 font-normal">DATA FETCHED</th>
                    <th className="px-4 py-2 font-normal">DETAIL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {providers.map((provider) => (
                    <tr key={provider.name} className="text-slate-300">
                      <td className="px-4 py-2">{provider.name}</td>
                      <td className="px-4 py-2">
                        <Badge tone={providerTone(provider)}>{providerLabel(provider)}</Badge>
                      </td>
                      <td className="px-4 py-2 text-right">{formatNumber(provider.downloaded)}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(provider.validated)}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(provider.rejected)}</td>
                      <td className="px-4 py-2">{cacheAge(provider)}</td>
                      <td className="px-4 py-2">{formatIso(provider.fetchedAt)}</td>
                      <td
                        className="max-w-[320px] truncate px-4 py-2 text-muted"
                        title={provider.error ?? provider.note ?? ""}
                      >
                        {provider.error ?? provider.note ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6 text-center font-mono text-[11px] text-muted">NO SYNCHRONIZATION HAS RUN YET</div>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader eyebrow="SYNC HISTORY" title="Recent synchronization runs" />
        <PanelBody className="p-0">
          {syncRuns.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left font-mono text-[10px]">
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className="px-4 py-2 font-normal">GENERATED</th>
                    <th className="px-4 py-2 font-normal">STATUS</th>
                    <th className="px-4 py-2 text-right font-normal">DURATION</th>
                    <th className="px-4 py-2 text-right font-normal">CATALOGUE</th>
                    <th className="px-4 py-2 text-right font-normal">GROUPS</th>
                    <th className="px-4 py-2 text-right font-normal">INSERTED</th>
                    <th className="px-4 py-2 text-right font-normal">UPDATED</th>
                    <th className="px-4 py-2 font-normal">DEGRADED GROUPS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {syncRuns.map((run) => (
                    <tr key={run.id} className="text-slate-300">
                      <td className="px-4 py-2">{formatIso(run.generatedAt)}</td>
                      <td className="px-4 py-2">
                        <Badge tone={run.status === "ok" ? "signal" : "warn"}>{run.status}</Badge>
                      </td>
                      <td className="px-4 py-2 text-right">{duration(run.durationMs)}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(run.objectCount)}</td>
                      <td className="px-4 py-2 text-right">
                        {run.completeness
                          ? `${run.completeness.groupsSuccessful}/${run.completeness.groupsAttempted}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2 text-right">{formatNumber(run.newObjects)}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(run.updatedElements)}</td>
                      <td className="max-w-[320px] truncate px-4 py-2 text-muted" title={run.degradedGroups.join(", ")}>
                        {run.degradedGroups.length ? run.degradedGroups.join(", ") : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6 text-center font-mono text-[11px] text-muted">NO SYNCHRONIZATION HAS RUN YET</div>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}
