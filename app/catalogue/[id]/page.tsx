import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, Metric } from "@/components/ui/primitives";
import { CopyButton } from "@/components/ui/copy-button";
import { OBJECT_COLORS, OBJECT_LABELS } from "@/components/dashboard/object-colors";
import { loadObjectDetail } from "@/lib/data/app-data";
import { DataError } from "@/components/ui/data-error";
import { elementAgeDays } from "@/lib/orbital/elements";
import { formatFixed, formatIso } from "@/lib/utils";

export const metadata: Metadata = { title: "Object detail" };
export const dynamic = "force-dynamic";

function Field({ label, value, mono = false }: { label: string; value: string | number | null | undefined; mono?: boolean }) {
  const available = value !== null && value !== undefined && value !== "" && (typeof value !== "number" || Number.isFinite(value));
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 last:border-0">
      <dt className="shrink-0 text-[11px] text-muted">{label}</dt>
      <dd className={`min-w-0 truncate text-right text-[11px] ${mono ? "num" : ""} ${available ? "text-slate-200" : "text-muted/60"}`}>
        {available ? value : "UNAVAILABLE"}
      </dd>
    </div>
  );
}

export default async function ObjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,6}$/.test(id)) notFound();
  const { data, error } = await loadObjectDetail(Number(id));
  if (error) {
    return (
      <div className="space-y-4">
        <div className="border-b border-line pb-4">
          <div className="eyebrow mb-1.5">CATALOGUE / OBJECT DETAIL</div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-50">Object detail unavailable</h1>
        </div>
        <DataError message={error} />
      </div>
    );
  }
  const { object, generatedAt } = data;
  if (!object) notFound();

  const age = elementAgeDays(object.elements?.epoch ?? null, new Date());
  const stale = age !== null && age > 7;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
        <div className="min-w-0">
          <div className="eyebrow mb-1.5">CATALOGUE / OBJECT DETAIL</div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="size-2 rounded-full" style={{ background: OBJECT_COLORS[object.objectType] }} />
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-50">{object.name}</h1>
            <Badge tone={object.objectType === "DEBRIS" ? "warn" : "accent"}>{OBJECT_LABELS[object.objectType]}</Badge>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[10px] text-muted">
            <span>NORAD {object.noradId}</span>
            <CopyButton value={String(object.noradId)} label="COPY ID" />
            {object.internationalDesignator ? (
              <>
                <span>INTL {object.internationalDesignator}</span>
                <CopyButton value={object.internationalDesignator} label="COPY INTL" />
              </>
            ) : null}
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/tracker?object=${object.noradId}`} className="rounded-[3px] border border-accent/50 bg-accent/15 px-3 py-2 text-xs text-accent hover:bg-accent/25">
            FOCUS ON GLOBE →
          </Link>
          <Link href="/catalogue" className="rounded-[3px] border border-line px-3 py-2 text-xs text-slate-300 hover:border-accent/40">
            BACK TO CATALOGUE
          </Link>
        </div>
      </div>

      <Panel>
        <PanelHeader eyebrow="DERIVED ORBIT" title="Mean orbital parameters" action={<Badge tone={stale ? "warn" : "signal"}>{age === null ? "NO EPOCH" : `ELEMENT AGE ${age.toFixed(1)} D`}</Badge>} />
        <PanelBody className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
          <Metric label="Mean altitude" value={object.derived ? formatFixed(object.derived.meanAltitudeKm, 0) : "—"} note="km · two-body estimate" />
          <Metric label="Apogee" value={object.derived ? formatFixed(object.derived.apogeeKm, 0) : "—"} note="km · estimated" />
          <Metric label="Perigee" value={object.derived ? formatFixed(object.derived.perigeeKm, 0) : "—"} note="km · estimated" />
          <Metric label="Period" value={object.derived ? formatFixed(object.derived.periodMinutes, 1) : "—"} note="minutes" tone="accent" />
          <Metric label="Mean velocity" value={object.derived ? formatFixed(object.derived.meanVelocityKmS, 2) : "—"} note="km/s · circular equivalent" />
          <Metric label="Orbit class" value={object.derived?.orbitClass ?? "—"} note="documented display band" />
        </PanelBody>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader eyebrow="ORBITAL ELEMENTS" title="GP / OMM values" />
          <PanelBody>
            <dl>
              <Field label="Element epoch (UTC)" value={object.elements ? formatIso(object.elements.epoch) : null} />
              <Field label="Mean motion (rev/day)" value={object.elements ? formatFixed(object.elements.meanMotion, 8) : null} mono />
              <Field label="Eccentricity" value={object.elements ? formatFixed(object.elements.eccentricity, 7) : null} mono />
              <Field label="Inclination (deg)" value={object.elements ? formatFixed(object.elements.inclination, 4) : null} mono />
              <Field label="RA of ascending node (deg)" value={object.elements ? formatFixed(object.elements.raan, 4) : null} mono />
              <Field label="Argument of perigee (deg)" value={object.elements ? formatFixed(object.elements.argPerigee, 4) : null} mono />
              <Field label="Mean anomaly (deg)" value={object.elements ? formatFixed(object.elements.meanAnomaly, 4) : null} mono />
              <Field label="BSTAR" value={object.elements ? object.elements.bstar.toExponential(5) : null} mono />
              <Field label="Mean motion dot" value={object.elements ? object.elements.meanMotionDot.toExponential(5) : null} mono />
              <Field label="Mean motion ddot" value={object.elements ? object.elements.meanMotionDdot.toExponential(5) : null} mono />
              <Field label="Element set number" value={object.elements?.elementSetNo} mono />
              <Field label="Revolutions at epoch" value={object.elements?.revAtEpoch} mono />
            </dl>
          </PanelBody>
        </Panel>

        <div className="space-y-4">
          <Panel>
            <PanelHeader eyebrow="IDENTITY" title="Catalogue metadata" />
            <PanelBody>
              <dl>
                <Field label="Object type (SATCAT)" value={object.sourceObjectType} />
                <Field label="Owner / organization" value={object.owner} />
                <Field label="Operational status" value={object.opsStatus.replace("_", " ")} />
                <Field label="Launch date" value={object.launchDate} />
                <Field label="Launch site" value={object.launchSite} />
                <Field label="Decay date" value={object.decayDate} />
              </dl>
            </PanelBody>
          </Panel>
          <Panel>
            <PanelHeader eyebrow="PROVENANCE" title="Source and freshness" />
            <PanelBody>
              <dl>
                <Field label="Provider groups" value={object.sources.join(", ")} />
                <Field label="Record updated" value={formatIso(object.updatedAt)} />
                <Field label="Catalogue sync" value={generatedAt ? formatIso(generatedAt) : null} />
                <Field label="Propagation input" value="SGP4 / OMM mean elements" />
              </dl>
              <p className="mt-3 border-t border-line pt-3 text-[10px] leading-relaxed text-muted">
                Positions derived from these elements are estimates. The element epoch above is the authoritative time of
                the orbital model; older sets accumulate error. No live sensor tracking is available.
              </p>
            </PanelBody>
          </Panel>
        </div>
      </div>
    </div>
  );
}
