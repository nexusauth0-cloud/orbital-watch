import type { Metadata } from "next";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Bar, Badge } from "@/components/ui/primitives";
import { OBJECT_COLORS, OBJECT_LABELS } from "@/components/dashboard/object-colors";
import { loadAnalyticsData } from "@/lib/data/app-data";
import { DataError } from "@/components/ui/data-error";
import { ALTITUDE_BANDS, INCLINATION_BANDS } from "@/lib/data/stats";
import { formatIso, formatNumber } from "@/lib/utils";
import type { ObjectType } from "@/lib/types";

export const metadata: Metadata = { title: "Orbital Analytics" };
export const dynamic = "force-dynamic";

function Distribution({ items, max, color = "accent" }: { items: { label: string; value: number }[]; max: number; color?: "accent" | "signal" | "warn" | "neutral" }) {
  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.label}>
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-slate-400">{item.label}</span>
            <span className="num shrink-0 text-slate-200">{formatNumber(item.value)}</span>
          </div>
          <Bar value={item.value} max={max} tone={color} />
        </div>
      ))}
    </div>
  );
}

export default async function AnalyticsPage() {
  const { data, error } = await loadAnalyticsData();
  const { analytics, stats, history } = data;
  const maxOf = (items: { value: number }[]) => Math.max(1, ...items.map((item) => item.value));

  const trend = history.slice(-24);
  const trendPoints = trend
    .map((point, index) => {
      const x = trend.length === 1 ? 0 : (index / (trend.length - 1)) * 100;
      const max = Math.max(1, ...trend.map((p) => p.objectsWithElements));
      const y = 100 - (point.objectsWithElements / max) * 88 - 6;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");

  return (
    <div className="space-y-4">
      <div className="border-b border-line pb-4">
        <div className="eyebrow mb-1.5">INTELLIGENCE / ORBITAL ANALYTICS</div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-50">Orbital population analysis</h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted">
          All charts are computed from the synchronized catalogue. Altitude and velocity values are two-body estimates from
          mean elements; bands and boundaries are documented in Settings.
        </p>
      </div>

      {error ? <DataError message={error} /> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader eyebrow="COMPOSITION" title="Objects by classification" action={<Badge>{formatNumber(stats.totalObjects)} OBJECTS</Badge>} />
          <PanelBody>
            <Distribution
              items={analytics.byType.map((item) => ({
                label: OBJECT_LABELS[item.label as ObjectType] ?? item.label,
                value: item.value,
              }))}
              max={maxOf(analytics.byType)}
            />
            <p className="mt-4 border-t border-line pt-3 text-[10px] leading-relaxed text-muted">
              Classification uses the SATCAT OBJECT_TYPE field. Objects without a recognized type remain unclassified.
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="ORBIT REGIME" title="Objects by orbit class" />
          <PanelBody>
            <Distribution items={analytics.byOrbitClass} max={maxOf(analytics.byOrbitClass)} color="signal" />
            <p className="mt-4 border-t border-line pt-3 text-[10px] leading-relaxed text-muted">
              LEO &lt; 2,000 km; MEO 2,000–35,000 km; GEO near 35,786 km with low inclination/eccentricity; HEO for
              remaining high-apogee or crossing orbits. {formatNumber(analytics.missingElements)} objects lack elements.
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="ALTITUDE" title="Mean altitude distribution" />
          <PanelBody>
            <Distribution items={ALTITUDE_BANDS.map((band) => ({ label: band.label, value: analytics.byAltitudeBand.find((item) => item.label === band.label)?.value ?? 0 }))} max={maxOf(analytics.byAltitudeBand)} />
            <p className="mt-4 border-t border-line pt-3 text-[10px] text-muted">
              Mean altitude = semi-major axis − Earth equatorial radius. Not a perigee/apogee measurement.
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="INCLINATION" title="Inclination distribution" />
          <PanelBody>
            <Distribution items={INCLINATION_BANDS.map((band) => ({ label: band.label, value: analytics.byInclinationBand.find((item) => item.label === band.label)?.value ?? 0 }))} max={maxOf(analytics.byInclinationBand)} color="warn" />
            <p className="mt-4 border-t border-line pt-3 text-[10px] text-muted">
              Inclination is the GP mean element at the element epoch, in degrees relative to the equator.
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="ORIGIN" title="Top owners / organizations" />
          <PanelBody>
            <Distribution items={analytics.byOwner} max={maxOf(analytics.byOwner)} color="neutral" />
            <p className="mt-4 border-t border-line pt-3 text-[10px] text-muted">
              Owner codes are supplied by SATCAT. Blank or unrecognized owner codes are grouped as UNAVAILABLE.
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="CATALOGUE TREND" title="Synchronization checkpoints" action={<Badge>{history.length} RUNS</Badge>} />
          <PanelBody>
            {trend.length > 1 ? (
              <div>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-40 w-full border-b border-line">
                  <polyline points={trendPoints} fill="none" stroke="#55d6e6" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
                </svg>
                <div className="mt-2 flex justify-between font-mono text-[10px] text-muted">
                  <span>{formatIso(trend[0].at)}</span>
                  <span>{formatIso(trend[trend.length - 1].at)}</span>
                </div>
                <p className="mt-3 border-t border-line pt-3 text-[10px] leading-relaxed text-muted">
                  This is the history of our own synchronizations, not a validated history of orbital population growth.
                  Coverage changes when provider groups change.
                </p>
              </div>
            ) : (
              <p className="py-10 text-center font-mono text-[11px] text-muted">
                At least two synchronizations are required to display a trend.
              </p>
            )}
          </PanelBody>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 font-mono text-[10px] text-muted">
        {(Object.keys(OBJECT_COLORS) as ObjectType[]).map((type) => (
          <span key={type} className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full" style={{ background: OBJECT_COLORS[type] }} />
            {OBJECT_LABELS[type].toUpperCase()}
          </span>
        ))}
      </div>
    </div>
  );
}
