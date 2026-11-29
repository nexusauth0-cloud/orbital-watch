import type { Metadata } from "next";
import Link from "next/link";
import { Activity, CalendarClock, CircleDot } from "lucide-react";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { loadEventsData } from "@/lib/data/app-data";
import { DataError } from "@/components/ui/data-error";
import { formatIso, formatNumber, formatRelative } from "@/lib/utils";

export const metadata: Metadata = { title: "Events" };
export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const { data, error } = await loadEventsData();
  const { changes, history } = data;

  return (
    <div className="space-y-4">
      <div className="border-b border-line pb-4">
        <div className="eyebrow mb-1.5">INTELLIGENCE / EVENT LOG</div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-50">Catalogue events</h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted">
          Events are derived from differences between successive catalogue synchronizations. No observations, maneuvers or
          conjunctions are inferred here.
        </p>
      </div>

      {error ? <DataError message={error} /> : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel>
          <PanelHeader eyebrow="RECORDED DIFFERENCES" title="Object-level changes" action={<Badge>{formatNumber(changes.length)} EVENTS</Badge>} />
          <PanelBody className="p-0">
            {changes.length ? (
              <ul className="divide-y divide-line/70">
                {changes.map((change, index) => (
                  <li key={`${change.noradId}-${index}`} className="flex items-start gap-3 px-4 py-3">
                    <CircleDot className={`mt-0.5 size-3.5 shrink-0 ${change.kind === "new" ? "text-signal" : change.kind === "decayed" ? "text-danger" : "text-accent"}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/catalogue/${change.noradId}`} className="truncate text-[12px] text-slate-100 hover:text-accent">
                          {change.name}
                        </Link>
                        <Badge tone={change.kind === "new" ? "signal" : change.kind === "decayed" ? "danger" : "accent"}>
                          {change.kind}
                        </Badge>
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-muted">
                        NORAD {change.noradId} · {change.detail}
                      </div>
                    </div>
                    <span className="num shrink-0 font-mono text-[10px] text-muted" title={formatIso(change.at)}>
                      {formatRelative(change.at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Activity className="size-6" />}
                title="No differences recorded"
                description="A baseline sync has no prior catalogue to compare against. Events will appear after the next synchronization."
              />
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader eyebrow="SYNCHRONIZATION HISTORY" title="Checkpoints" />
          <PanelBody className="p-0">
            {history.length ? (
              <ol className="relative space-y-0 px-4 py-3">
                {history.map((point, index) => (
                  <li key={`${point.at}-${index}`} className="relative flex gap-3 border-l border-line pb-4 pl-4 last:border-transparent last:pb-0">
                    <span className="absolute -left-[3px] top-1 size-[5px] rounded-full bg-accent" />
                    <div className="min-w-0 flex-1">
                      <div className="num font-mono text-[10px] text-slate-200">{formatIso(point.at)}</div>
                      <div className="mt-1 font-mono text-[10px] text-muted">
                        {formatNumber(point.objectsWithElements)} with elements · {formatNumber(point.publishedCatalogueCount)} published
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState
                icon={<CalendarClock className="size-6" />}
                title="No checkpoints yet"
                description="Each successful synchronization appends a timestamped catalogue checkpoint for trend analysis."
              />
            )}
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
}
