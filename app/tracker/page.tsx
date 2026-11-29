import type { Metadata } from "next";
import { TrackerWorkspace } from "@/components/tracker/tracker-workspace";
import { DataError } from "@/components/ui/data-error";
import { loadTrackerData } from "@/lib/data/app-data";
import { formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Live Tracker" };
export const dynamic = "force-dynamic";

export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ object?: string }>;
}) {
  const { object } = await searchParams;
  const initialId = object && /^\d{1,6}$/.test(object) ? Number(object) : null;
  const initialTime = new Date().toISOString();
  const { data, error } = await loadTrackerData(initialId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="eyebrow mb-1.5">OPERATIONS / LIVE TRACKER</div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-50">Orbital position visualization</h1>
          <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted">
            SGP4 propagation from GP mean elements. &ldquo;Live&rdquo; refers to an adjustable simulation clock, not a live
            sensor feed. Increase the render budget only if your device can sustain it.
          </p>
        </div>
        <div className="font-mono text-[10px] text-muted">
          {formatNumber(data.objects.length)} OBJECTS WITH ELEMENTS AVAILABLE
        </div>
      </div>
      {error ? <DataError message={error} /> : null}
      <TrackerWorkspace
        objects={data.objects}
        syncedAt={data.syncedAt}
        initialSelectedId={initialId}
        initialTime={initialTime}
      />
    </div>
  );
}
