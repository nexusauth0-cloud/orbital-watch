import type { Metadata } from "next";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Metric } from "@/components/ui/primitives";
import { SyncButton } from "@/components/dashboard/sync-button";
import { CONFIG, GP_GROUPS } from "@/lib/config";
import { ORBIT_BOUNDARIES } from "@/lib/orbital/elements";
import { loadSettingsData } from "@/lib/data/app-data";
import { DataError } from "@/components/ui/data-error";
import { formatIso, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { data, error } = await loadSettingsData();
  const { providers, stats } = data;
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
              <Metric label="GP groups" value={String(GP_GROUPS.length)} note="Configured source groups" />
              <Metric label="Provider status" value={providers.some((p) => p.status === "failed") ? "DEGRADED" : providers.length ? "OK" : "UNSET"} note="Last synchronization" />
              <Metric label="Records" value={formatNumber(stats.totalObjects)} note="Normalized GP objects" />
            </div>
            <div className="border-t border-line pt-3">
              <div className="eyebrow mb-2">ENDPOINTS</div>
              <div className="space-y-1 font-mono text-[10px] text-slate-400">
                <div>https://celestrak.org/NORAD/elements/gp.php?GROUP=…&amp;FORMAT=json</div>
                <div>https://celestrak.org/pub/satcat.csv</div>
              </div>
            </div>
            <div className="border-t border-line pt-3">
              <div className="eyebrow mb-2">CONFIGURED GP GROUPS</div>
              <div className="flex flex-wrap gap-1.5">
                {GP_GROUPS.map((group) => (
                  <span key={group} className="rounded-[3px] border border-line px-2 py-1 font-mono text-[10px] text-slate-400">
                    {group}
                  </span>
                ))}
              </div>
            </div>
            <p className="border-t border-line pt-3 text-[11px] leading-relaxed text-muted">
              CelesTrak&apos;s public GP service offers curated groups, not a complete catalogue download. Debris coverage is
              limited to published special-interest groups. SATCAT supplies classification, owner and launch metadata for
              the entire published catalogue; only objects with GP elements are shown on the globe.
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
        <PanelHeader eyebrow="PROVIDER RUN LOG" title="Last synchronization detail" />
        <PanelBody className="p-0">
          {providers.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left font-mono text-[10px]">
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className="px-4 py-2 font-normal">SOURCE</th>
                    <th className="px-4 py-2 font-normal">STATUS</th>
                    <th className="px-4 py-2 text-right font-normal">RECORDS</th>
                    <th className="px-4 py-2 font-normal">DATA FETCHED</th>
                    <th className="px-4 py-2 font-normal">LATEST EPOCH</th>
                    <th className="px-4 py-2 font-normal">DETAIL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {providers.map((provider) => (
                    <tr key={provider.name} className="text-slate-300">
                      <td className="px-4 py-2">{provider.name}</td>
                      <td className="px-4 py-2">
                        <Badge tone={provider.status === "ok" ? "signal" : provider.status === "stale" ? "warn" : "danger"}>
                          {provider.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 text-right">{formatNumber(provider.records)}</td>
                      <td className="px-4 py-2">{formatIso(provider.fetchedAt)}</td>
                      <td className="px-4 py-2">{provider.providerEpoch ? formatIso(provider.providerEpoch) : "—"}</td>
                      <td className="max-w-[280px] truncate px-4 py-2 text-muted" title={provider.error ?? ""}>{provider.error ?? "—"}</td>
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
