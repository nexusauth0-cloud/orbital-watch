import Link from "next/link";
import { Activity, Database, Radio, ShieldAlert } from "lucide-react";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Bar, EmptyState, Metric } from "@/components/ui/primitives";
import { SyncButton } from "@/components/dashboard/sync-button";
import { OverviewGlobe, type GlobeObjectSummary } from "@/components/dashboard/overview-globe";
import { OBJECT_COLORS, OBJECT_LABELS } from "@/components/dashboard/object-colors";
import { readHistory, readSnapshot } from "@/lib/data/store";
import { computeAnalytics, computeStats } from "@/lib/data/stats";
import { formatIso, formatNumber, formatRelative } from "@/lib/utils";
import type { ObjectType } from "@/lib/types";

export const dynamic = "force-dynamic";

function sampleForGlobe(objects: GlobeObjectSummary[], cap = 600): GlobeObjectSummary[] {
  if (objects.length <= cap) return objects;
  const stride = objects.length / cap;
  return Array.from({ length: cap }, (_, index) => objects[Math.floor(index * stride)]);
}

export default async function OverviewPage() {
  const snapshot = await readSnapshot();
  const stats = computeStats(snapshot);
  const analytics = computeAnalytics(snapshot);
  const history = await readHistory();
  const globeObjects = sampleForGlobe(
    (snapshot?.objects ?? []).map((object) => ({
      noradId: object.noradId,
      name: object.name,
      objectType: object.objectType,
      meanAltitudeKm: object.derived?.meanAltitudeKm ?? null,
      epoch: object.elements?.epoch ?? null,
    })),
  );
  const providerFailures = (snapshot?.providers ?? []).filter((provider) => provider.status !== "ok");
  const typeMax = Math.max(1, ...analytics.byType.map((item) => item.value));
  const altitudeMax = Math.max(1, ...analytics.byAltitudeBand.map((item) => item.value));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="eyebrow mb-1.5">COMMAND OVERVIEW / SITUATIONAL AWARENESS</div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-50 sm:text-2xl">Monitoring Earth&apos;s orbital environment</h1>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted">
            Public-catalogue orbital data, propagated with SGP4. Positions are estimates derived from
            generalized elements — not live sensor observations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={snapshot ? "signal" : "warn"}>
            <Radio className="size-3" />
            {snapshot ? "CATALOGUE ONLINE" : "AWAITING SYNC"}
          </Badge>
          <SyncButton />
        </div>
      </div>

      <Panel>
        <PanelHeader eyebrow="CATALOGUE SNAPSHOT" title="Key figures" action={
          <span className="font-mono text-[10px] text-muted">
            {stats.lastSync ? `LAST SYNC ${formatRelative(stats.lastSync).toUpperCase()}` : "NO LAST SYNC"}
          </span>
        } />
        <PanelBody className="grid grid-cols-2 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8">
          <Metric label="Catalogued / GP" value={formatNumber(stats.totalObjects)} note="Objects with orbital elements" tone="accent" />
          <Metric label="Published SATCAT" value={formatNumber(stats.publishedCatalogueCount)} note="Undecayed catalogue records" />
          <Metric label="Catalogued debris" value={formatNumber(stats.cataloguedDebris)} note="SATCAT object type DEB" tone="warn" />
          <Metric label="Active payloads" value={formatNumber(stats.activePayloads)} note="Payloads marked operational" tone="signal" />
          <Metric label="Rocket bodies" value={formatNumber(stats.rocketBodies)} note="SATCAT object type R/B" />
          <Metric label="Other objects" value={formatNumber(stats.otherObjects)} note="Payload and unknown records" />
          <Metric label="GP coverage" value={stats.publishedCatalogueCount ? `${Math.round((stats.withOrbitalData / stats.publishedCatalogueCount) * 100)}%` : "—"} note="Elements / published catalogue" />
          <Metric label="Last sync" value={stats.lastSync ? formatRelative(stats.lastSync) : "—"} note={stats.lastSync ? formatIso(stats.lastSync) : "Never synchronized"} />
        </PanelBody>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel className="min-h-[520px]">
          <PanelHeader
            eyebrow="ORBITAL VISUALIZATION · WEBGL"
            title="Catalogued objects at estimated positions"
            action={<Link href="/tracker" className="font-mono text-[10px] tracking-wider text-accent hover:underline">OPEN TRACKER →</Link>}
          />
          <PanelBody className="p-0">
            <OverviewGlobe objects={globeObjects} generatedAt={stats.lastSync} />
          </PanelBody>
        </Panel>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <PanelHeader eyebrow="ORBITAL POPULATION" title="Classification" />
            <PanelBody className="space-y-3">
              {analytics.byType.length === 0 ? <div className="py-6 text-center font-mono text-[11px] text-muted">NO DATA</div> : null}
              {analytics.byType.map((item) => {
                const type = item.label as ObjectType;
                return (
                  <div key={item.label}>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-[11px] text-slate-300">
                        <span className="size-1.5 rounded-full" style={{ background: OBJECT_COLORS[type] ?? "#8aa0ac" }} />
                        {OBJECT_LABELS[type] ?? item.label}
                      </span>
                      <span className="num text-[11px] text-slate-200">{formatNumber(item.value)}</span>
                    </div>
                    <Bar value={item.value} max={typeMax} tone={type === "DEBRIS" ? "danger" : type === "PAYLOAD" ? "accent" : "neutral"} />
                  </div>
                );
              })}
              <p className="border-t border-line pt-3 text-[10px] leading-relaxed text-muted">
                Counts cover objects with GP elements in the configured CelesTrak groups, not the full physical debris population.
              </p>
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader eyebrow="DATA PROVIDERS" title="Synchronization status" />
            <PanelBody className="space-y-2.5">
              {(snapshot?.providers ?? []).slice(0, 8).map((provider) => (
                <div key={provider.name} className="flex items-start justify-between gap-2 border-b border-line/60 pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[10px] text-slate-300">{provider.name}</div>
                    <div className="mt-0.5 font-mono text-[9px] text-muted">
                      {formatNumber(provider.records)} records · {provider.cached ? "cached" : "fetched"}
                    </div>
                  </div>
                  <Badge tone={provider.status === "ok" ? "signal" : provider.status === "stale" ? "warn" : "danger"}>
                    {provider.status.toUpperCase()}
                  </Badge>
                </div>
              ))}
              {!snapshot ? <div className="py-4 text-center font-mono text-[11px] text-muted">NO PROVIDER RUN RECORDED</div> : null}
              {snapshot ? (
                <Link href="/settings" className="block pt-1 text-[11px] text-accent hover:underline">VIEW ALL PROVIDERS →</Link>
              ) : null}
            </PanelBody>
          </Panel>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Panel>
          <PanelHeader eyebrow="ALTITUDE DISTRIBUTION" title="Mean altitude bands" />
          <PanelBody className="space-y-3">
            {analytics.byAltitudeBand.map((band) => (
              <div key={band.label}>
                <div className="mb-1 flex justify-between gap-2 text-[11px]">
                  <span className="text-slate-400">{band.label}</span>
                  <span className="num text-slate-200">{formatNumber(band.value)}</span>
                </div>
                <Bar value={band.value} max={altitudeMax} />
              </div>
            ))}
            <p className="border-t border-line pt-2 text-[10px] text-muted">Two-body estimates from mean motion. Bands are documented in Settings.</p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="CATALOGUE ACTIVITY" title="Recorded changes" action={<Link href="/events" className="font-mono text-[10px] text-accent hover:underline">ALL EVENTS →</Link>} />
          <PanelBody className="p-0">
            {snapshot?.changes?.length ? (
              <ul className="divide-y divide-line/70">
                {snapshot.changes.slice(0, 6).map((change, index) => (
                  <li key={`${change.noradId}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
                    <Activity className="size-3.5 shrink-0 text-accent" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] text-slate-200">{change.name}</div>
                      <div className="font-mono text-[9px] text-muted">NORAD {change.noradId} · {change.kind.replace("-", " ")}</div>
                    </div>
                    <span className="num shrink-0 font-mono text-[9px] text-muted">{formatRelative(change.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Database className="size-6" />}
                title="No recorded changes"
                description="Changes appear after a second catalogue synchronization. The first sync only establishes the baseline."
              />
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="DATA TRUST" title="Interpretation limits" />
          <PanelBody className="space-y-3 text-[11px] leading-relaxed text-slate-400">
            <div className="flex gap-2.5">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
              <span>Catalogues are incomplete. Most untracked fragments are too small for routine public orbit determination.</span>
            </div>
            <div className="flex gap-2.5">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
              <span>GP/TLE elements describe mean orbits. Propagated positions degrade as element sets age.</span>
            </div>
            <div className="flex gap-2.5">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
              <span>Provider failures are shown explicitly; stale cached data is labelled, never replaced with mock records.</span>
            </div>
            {providerFailures.length ? (
              <div className="border-t border-line pt-3 font-mono text-[10px] text-danger">
                {providerFailures.length} provider group(s) reported an error in the last run.
              </div>
            ) : null}
            {history.length > 1 ? (
              <div className="font-mono text-[10px] text-muted">{history.length} synchronization checkpoints recorded.</div>
            ) : null}
          </PanelBody>
        </Panel>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 font-mono text-[10px] text-muted">
        <span>ORBITAL WATCH · PUBLIC DATA RESEARCH TOOL · NOT FOR FLIGHT SAFETY OPERATIONS</span>
        <span>SOURCES: CELESTRAK GP / SATCAT · SGP4 PROPAGATION</span>
      </footer>
    </div>
  );
}
