"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Radar, ShieldAlert } from "lucide-react";
import { Badge, Button, EmptyState } from "@/components/ui/primitives";
import { cn, formatFixed, formatIso, formatRelative } from "@/lib/utils";

interface Candidate {
  noradA: number;
  noradB: number;
  nameA: string;
  nameB: string;
  typeA: string;
  typeB: string;
  distanceKm: number;
  relativeSpeedKmS: number;
  minDistanceKm: number;
  minTime: string;
}

interface ScreeningResponse {
  candidates: Candidate[];
  screened: number;
  windowMinutes: number;
  coLocatedPairsExcluded: number;
  time: string;
  syncedAt: string;
  error?: string;
}

export function ConjunctionMonitor() {
  const [threshold, setThreshold] = useState(50);
  const [time, setTime] = useState<string>("");
  const [data, setData] = useState<ScreeningResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const screen = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ threshold: String(threshold), limit: "100" });
    if (time) params.set("time", new Date(time).toISOString());
    try {
      const response = await fetch(`/api/conjunctions?${params.toString()}`);
      const payload = (await response.json()) as ScreeningResponse;
      if (!response.ok) throw new Error(payload.error ?? "Screening failed");
      setData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Screening failed");
    } finally {
      setLoading(false);
    }
  }, [threshold, time]);

  useEffect(() => {
    // Initial screening uses the server's current UTC time.
    queueMicrotask(() => void screen());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-end gap-3 p-3">
        <label>
          <span className="eyebrow mb-1.5 block">DISTANCE THRESHOLD · KM</span>
          <input type="number" min={1} max={500} value={threshold} onChange={(event) => setThreshold(Number(event.target.value))} className="num w-28 rounded-[3px] border border-line bg-void/70 px-2 py-2 text-xs text-slate-100 outline-none focus:border-accent/60" />
        </label>
        <label>
          <span className="eyebrow mb-1.5 block">SCREENING EPOCH · UTC</span>
          <input type="datetime-local" value={time} onChange={(event) => setTime(event.target.value)} className="num rounded-[3px] border border-line bg-void/70 px-2 py-2 text-xs text-slate-100 outline-none focus:border-accent/60" />
        </label>
        <Button onClick={() => void screen()} disabled={loading}>
          <Radar className="size-3.5" />
          {loading ? "SCREENING…" : "RUN SCREENING"}
        </Button>
        <Button variant="ghost" onClick={() => { setTime(""); setThreshold(50); }} disabled={loading}>
          RESET
        </Button>
        <div className="ml-auto font-mono text-[10px] text-muted">
          {data
            ? `${data.screened.toLocaleString()} OBJECTS SCREENED · ${data.candidates.length} PAIRS · ${data.coLocatedPairsExcluded} LOW-RELATIVE EXCLUDED`
            : "—"}
        </div>
      </div>

      {error ? <div className="rounded-[3px] border border-danger/40 bg-danger/5 p-3 text-xs text-danger">{error}</div> : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="panel overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <div className="eyebrow">PRELIMINARY GEOMETRIC SCREENING</div>
            <h2 className="mt-1 text-[13px] font-semibold text-slate-100">Instantaneous proximity candidates</h2>
          </div>
          {data && data.candidates.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[11px]">
                <thead className="border-b border-line font-mono text-[10px] text-muted">
                  <tr>
                    <th className="px-3 py-2 font-normal">OBJECT A</th>
                    <th className="px-3 py-2 font-normal">OBJECT B</th>
                    <th className="px-3 py-2 text-right font-normal">DIST KM</th>
                    <th className="px-3 py-2 text-right font-normal">MIN KM</th>
                    <th className="px-3 py-2 text-right font-normal">REL V KM/S</th>
                    <th className="px-3 py-2 font-normal">CLOSEST APPROACH</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {data.candidates.map((candidate) => (
                    <tr key={`${candidate.noradA}-${candidate.noradB}`} className="hover:bg-accent/[0.04]">
                      <td className="max-w-[200px] truncate px-3 py-2.5">
                        <Link href={`/catalogue/${candidate.noradA}`} className="text-slate-200 hover:text-accent">{candidate.nameA}</Link>
                        <div className="num font-mono text-[9px] text-muted">NORAD {candidate.noradA}</div>
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-2.5">
                        <Link href={`/catalogue/${candidate.noradB}`} className="text-slate-200 hover:text-accent">{candidate.nameB}</Link>
                        <div className="num font-mono text-[9px] text-muted">NORAD {candidate.noradB}</div>
                      </td>
                      <td className="num px-3 py-2.5 text-right text-warn">{formatFixed(candidate.distanceKm, 1)}</td>
                      <td className={cn("num px-3 py-2.5 text-right", candidate.minDistanceKm < 10 ? "text-danger" : "text-slate-200")}>
                        {formatFixed(candidate.minDistanceKm, 1)}
                      </td>
                      <td className="num px-3 py-2.5 text-right text-slate-200">{formatFixed(candidate.relativeSpeedKmS, 2)}</td>
                      <td className="px-3 py-2.5 font-mono text-[10px] text-muted">{formatIso(candidate.minTime)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Radar className="size-6" />}
              title={data ? "No pairs within threshold" : "Screening not yet run"}
              description="Increase the distance threshold or select a different screening epoch. Zero results are not evidence of zero collision risk."
            />
          )}
          {data ? (
            <div className="border-t border-line px-4 py-2 font-mono text-[10px] text-muted">
              EPOCH {formatIso(data.time)} · REFINEMENT WINDOW ±{data.windowMinutes} MIN · CATALOGUE {formatRelative(data.syncedAt)}
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="panel border-warn/30 p-4">
            <div className="mb-2 flex items-center gap-2 text-warn">
              <ShieldAlert className="size-4" />
              <span className="text-[12px] font-semibold">Not a collision prediction</span>
            </div>
            <ul className="space-y-2 text-[11px] leading-relaxed text-muted">
              <li>This screen compares propagated catalogue positions at one epoch and refines candidates over a short window.</li>
              <li>No covariance or uncertainty data is available in the public GP feed, so no probability of collision can be calculated.</li>
              <li>Close approach distance does not encode risk: object size, covariance and encounter geometry are required.</li>
              <li>Pairs within the threshold that share an element set or have relative speed below 10 m/s are counted separately and excluded; these are typically attached or formation-flying catalogue entries.</li>
              <li>Visual proximity on the globe has no relationship to screening results shown here.</li>
            </ul>
          </div>
          <div className="panel p-4">
            <div className="eyebrow mb-2">METHOD</div>
            <div className="space-y-2 text-[11px] leading-relaxed text-slate-400">
              <p>Spatial hash of ECEF positions at the screening epoch, followed by 1-minute sampling of candidate pairs.</p>
              <p>Relative velocity is computed in the TEME frame from SGP4 state vectors.</p>
              <p>Pairs with matching mean elements or relative speed below 10 m/s are counted separately and excluded.</p>
              {data ? <Badge tone="accent">{data.screened.toLocaleString()} ELEMENT SETS PROPAGATED</Badge> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
