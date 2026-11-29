"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Crosshair, Pause, Play, Search } from "lucide-react";
import { GlobeView } from "@/components/globe/globe-view";
import type { GlobeMarker } from "@/components/globe/types";
import { OBJECT_COLORS, OBJECT_LABELS } from "@/components/dashboard/object-colors";
import { Badge, Button } from "@/components/ui/primitives";
import { ecefToScene } from "@/lib/visualization/geo";
import { formatFixed, formatIso } from "@/lib/utils";
import type { BatchPositionResult, BatchPosition, ObjectType } from "@/lib/types";

export interface TrackerObject {
  noradId: number;
  name: string;
  objectType: ObjectType;
  meanAltitudeKm: number | null;
  epoch: string | null;
}

const TYPES: ObjectType[] = ["PAYLOAD", "ROCKET_BODY", "DEBRIS", "UNKNOWN"];
const BATCH_SIZE = 500;

function sample<T>(items: T[], cap: number): T[] {
  if (items.length <= cap) return items;
  const stride = items.length / cap;
  return Array.from({ length: cap }, (_, index) => items[Math.floor(index * stride)]);
}

export function TrackerWorkspace({
  objects,
  syncedAt,
  initialSelectedId = null,
  initialTime,
}: {
  objects: TrackerObject[];
  syncedAt: string | null;
  initialSelectedId?: number | null;
  initialTime: string;
}) {
  const [enabled, setEnabled] = useState<Record<ObjectType, boolean>>({
    PAYLOAD: true,
    ROCKET_BODY: true,
    DEBRIS: true,
    UNKNOWN: true,
  });
  const [minAltitude, setMinAltitude] = useState("");
  const [maxAltitude, setMaxAltitude] = useState("");
  const [maxObjects, setMaxObjects] = useState(1500);
  const [showGrid, setShowGrid] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [time, setTime] = useState<Date>(() => new Date(initialTime));
  const [playing, setPlaying] = useState(true);
  const [results, setResults] = useState<BatchPositionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(initialSelectedId);
  const [selectedPosition, setSelectedPosition] = useState<BatchPosition | null>(null);
  const [trajectory, setTrajectory] = useState<Array<[number, number, number]> | null>(null);
  const requestSeq = useRef(0);

  const filtered = useMemo(() => {
    const min = minAltitude === "" ? -Infinity : Number(minAltitude);
    const max = maxAltitude === "" ? Infinity : Number(maxAltitude);
    return objects.filter((object) => {
      if (!enabled[object.objectType]) return false;
      const alt = object.meanAltitudeKm;
      if (Number.isFinite(min) && (alt === null || alt < min)) return false;
      if (Number.isFinite(max) && (alt === null || alt > max)) return false;
      return true;
    });
  }, [objects, enabled, minAltitude, maxAltitude]);

  const visible = useMemo(() => sample(filtered, maxObjects), [filtered, maxObjects]);

  const loadPositions = useCallback(async (at: Date) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const batches: BatchPositionResult[] = [];
      for (let i = 0; i < visible.length; i += BATCH_SIZE) {
        const ids = visible.slice(i, i + BATCH_SIZE).map((object) => object.noradId);
        const response = await fetch("/api/positions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, time: at.toISOString() }),
        });
        const payload = (await response.json()) as BatchPositionResult & { error?: string };
        if (!response.ok) throw new Error(payload.error ?? "Propagation failed");
        batches.push(payload);
      }
      if (seq !== requestSeq.current) return;
      setResults({
        time: at.toISOString(),
        computed: batches.reduce((sum, batch) => sum + batch.computed, 0),
        positions: batches.flatMap((batch) => batch.positions),
        errors: batches.flatMap((batch) => batch.errors),
      });
    } catch (cause) {
      if (seq === requestSeq.current) setError(cause instanceof Error ? cause.message : "Propagation failed");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [visible]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPositions(time), 180);
    return () => window.clearTimeout(timer);
  }, [loadPositions, time]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setTime((current) => new Date(current.getTime() + 180_000)), 3000);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    if (selectedId === null) {
      queueMicrotask(() => setSelectedPosition(null));
      return;
    }
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/positions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: [selectedId], time: time.toISOString() }),
        });
        const payload = (await response.json()) as BatchPositionResult;
        if (active && payload.positions[0]) setSelectedPosition(payload.positions[0]);
      } catch {
        // Position overlay is optional; the main marker batch reports its own errors.
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedId, time]);

  useEffect(() => {
    if (selectedId === null) {
      queueMicrotask(() => setTrajectory(null));
      return;
    }
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`/api/catalog/${selectedId}?trajectory=1`);
        if (!active || !response.ok) return;
        const detail = (await response.json()) as { trajectory: Array<[number, number, number]> | null };
        setTrajectory(detail.trajectory);
      } catch {
        if (active) setTrajectory(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedId]);

  const byId = useMemo(() => new Map(objects.map((object) => [object.noradId, object])), [objects]);
  const markers = useMemo<GlobeMarker[]>(() => {
    if (!results) return [];
    const result: GlobeMarker[] = [];
    for (const position of results.positions) {
      const object = byId.get(position.noradId);
      if (!object) continue;
      result.push({
        noradId: position.noradId,
        name: object.name,
        color: OBJECT_COLORS[object.objectType],
        position: ecefToScene(position.x, position.y, position.z),
        altitudeKm: position.altitudeKm,
        latitude: position.latitude,
        longitude: position.longitude,
      });
    }
    return result;
  }, [results, byId]);

  const selected = selectedId !== null ? byId.get(selectedId) : null;
  const suggestions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const numeric = /^\d{1,6}$/.test(needle) ? Number(needle) : null;
    return objects
      .filter((object) =>
        object.name.toLowerCase().includes(needle) ||
        object.noradId === numeric ||
        (object.name.toLowerCase().startsWith(needle) && object.objectType === "PAYLOAD"),
      )
      .slice(0, 8);
  }, [objects, query]);

  const focusTarget = useMemo<[number, number, number] | null>(() => {
    if (!selectedPosition) return null;
    return ecefToScene(selectedPosition.x, selectedPosition.y, selectedPosition.z);
  }, [selectedPosition]);

  function step(minutes: number) {
    setPlaying(false);
    setTime((current) => new Date(current.getTime() + minutes * 60_000));
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="panel p-3">
          <div className="eyebrow mb-2">OBJECT SELECTION</div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && suggestions[0]) {
                  setSelectedId(suggestions[0].noradId);
                  setQuery("");
                }
              }}
              placeholder="Search name or NORAD ID"
              className="w-full rounded-[3px] border border-line bg-void/70 py-2 pl-8 pr-2 text-xs text-slate-100 outline-none placeholder:text-muted/70 focus:border-accent/60"
            />
            {query && suggestions.length ? (
              <div className="absolute z-40 mt-1 w-full overflow-hidden rounded-[3px] border border-line-strong bg-surface-2 shadow-2xl">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion.noradId}
                    type="button"
                    onClick={() => {
                      setSelectedId(suggestion.noradId);
                      setQuery("");
                    }}
                    className="flex w-full items-center gap-2 border-b border-line/60 px-2.5 py-2 text-left text-[11px] text-slate-200 last:border-0 hover:bg-accent/10"
                  >
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: OBJECT_COLORS[suggestion.objectType] }} />
                    <span className="truncate">{suggestion.name}</span>
                    <span className="num ml-auto shrink-0 font-mono text-[9px] text-muted">{suggestion.noradId}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {selected ? (
            <div className="mt-3 rounded-[3px] border border-accent/30 bg-accent/[0.06] p-2.5">
              <div className="eyebrow mb-1">SELECTED</div>
              <div className="truncate text-[12px] text-slate-100">{selected.name}</div>
              <div className="num mt-1 font-mono text-[10px] text-accent">NORAD {selected.noradId}</div>
              {selectedPosition ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-[10px] text-muted">
                  <dt>ALT</dt><dd className="text-right text-slate-200">{formatFixed(selectedPosition.altitudeKm, 0)} km</dd>
                  <dt>VEL</dt><dd className="text-right text-slate-200">{formatFixed(selectedPosition.velocityKmS, 2)} km/s</dd>
                  <dt>LAT</dt><dd className="text-right text-slate-200">{formatFixed(selectedPosition.latitude, 2)}°</dd>
                  <dt>LON</dt><dd className="text-right text-slate-200">{formatFixed(selectedPosition.longitude, 2)}°</dd>
                </dl>
              ) : (
                <div className="mt-2 font-mono text-[10px] text-muted">PROPAGATION PENDING…</div>
              )}
              <Link href={`/catalogue/${selected.noradId}`} className="mt-2 block border-t border-accent/20 pt-2 text-[10px] text-accent hover:underline">
                OPEN OBJECT RECORD →
              </Link>
            </div>
          ) : (
            <p className="mt-3 text-[10px] leading-relaxed text-muted">
              Select an object to highlight it and draw its predicted ECEF trajectory.
            </p>
          )}
        </div>

        <div className="panel p-3">
          <div className="eyebrow mb-2">CLASSIFICATION FILTER</div>
          <div className="space-y-1.5">
            {TYPES.map((type) => (
              <label key={type} className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={enabled[type]}
                  onChange={() => setEnabled((current) => ({ ...current, [type]: !current[type] }))}
                  className="size-3 accent-[#55d6e6]"
                />
                <span className="size-1.5 rounded-full" style={{ background: OBJECT_COLORS[type] }} />
                {OBJECT_LABELS[type].toUpperCase()}
              </label>
            ))}
          </div>
        </div>

        <div className="panel p-3">
          <div className="eyebrow mb-2">ALTITUDE FILTER · KM</div>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" value={minAltitude} onChange={(event) => setMinAltitude(event.target.value)} placeholder="min" className="num w-full rounded-[3px] border border-line bg-void/70 px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-accent/60" />
            <input type="number" value={maxAltitude} onChange={(event) => setMaxAltitude(event.target.value)} placeholder="max" className="num w-full rounded-[3px] border border-line bg-void/70 px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-accent/60" />
          </div>
          <div className="eyebrow mb-2 mt-4">RENDER BUDGET</div>
          <select value={maxObjects} onChange={(event) => setMaxObjects(Number(event.target.value))} className="w-full rounded-[3px] border border-line bg-void/70 px-2 py-1.5 text-[11px] text-slate-200 outline-none focus:border-accent/60">
            {[400, 800, 1500, 3000, 4000].map((value) => <option key={value} value={value}>{value.toLocaleString()} markers</option>)}
          </select>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant={showGrid ? "secondary" : "ghost"} onClick={() => setShowGrid((value) => !value)}>GRID</Button>
            <Button size="sm" variant={autoRotate ? "secondary" : "ghost"} onClick={() => setAutoRotate((value) => !value)}>SPIN</Button>
          </div>
        </div>
      </div>

      <div className="panel relative flex min-h-[620px] flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">WEBGL INSTANCED RENDERING</Badge>
            <span className="num font-mono text-[10px] text-muted">
              {results?.computed ?? 0} / {filtered.length} POSITIONS · {loading ? "UPDATING" : "READY"}
            </span>
          </div>
          <div className="font-mono text-[10px] text-muted">GP SYNC {syncedAt ? formatIso(syncedAt) : "—"}</div>
        </div>

        <div className="relative min-h-[520px] flex-1 grid-noise">
          <GlobeView
            markers={markers}
            selectedId={selectedId}
            onSelect={setSelectedId}
            orbitPath={trajectory}
            showGrid={showGrid}
            autoRotate={autoRotate}
            focusTarget={focusTarget}
          />
          {error ? (
            <div className="absolute left-3 top-3 z-20 rounded-[3px] border border-danger/40 bg-void/90 px-3 py-2 text-[11px] text-danger">
              {error}
            </div>
          ) : null}
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-[3px] border border-line bg-void/80 px-2 py-1 font-mono text-[10px] text-muted">
            TEME → ECEF · SGP4 ESTIMATES · NOT SENSOR OBSERVATIONS
          </div>
          {trajectory ? (
            <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-[3px] border border-signal/30 bg-void/80 px-2 py-1 font-mono text-[10px] text-signal">
              PREDICTED PATH ±90 MIN
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface/80 px-3 py-2.5">
          <Button size="sm" variant={playing ? "primary" : "secondary"} onClick={() => setPlaying((value) => !value)}>
            {playing ? <Pause className="size-3" /> : <Play className="size-3" />}
            {playing ? "PAUSE" : "RESUME"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => step(-10)}>−10 MIN</Button>
          <Button size="sm" variant="ghost" onClick={() => step(10)}>+10 MIN</Button>
          <Button size="sm" variant="ghost" onClick={() => { setPlaying(false); setTime(new Date()); }}>
            <Crosshair className="size-3" /> NOW
          </Button>
          <div className="num ml-2 font-mono text-[11px] text-accent">{time.toISOString().slice(0, 19).replace("T", " ")}Z</div>
          <div className="ml-auto font-mono text-[10px] text-muted">{playing ? "SIM RATE 60× REAL TIME" : "TIME HELD"}</div>
        </div>
      </div>
    </div>
  );
}
