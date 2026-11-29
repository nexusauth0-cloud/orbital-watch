"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Crosshair, Pause, Play } from "lucide-react";
import { GlobeView } from "@/components/globe/globe-view";
import type { GlobeMarker } from "@/components/globe/types";
import { OBJECT_COLORS, OBJECT_LABELS } from "@/components/dashboard/object-colors";
import { Button } from "@/components/ui/primitives";
import { ecefToScene } from "@/lib/visualization/geo";
import { cn, formatFixed } from "@/lib/utils";
import type { BatchPositionResult, ObjectType } from "@/lib/types";

export interface GlobeObjectSummary {
  noradId: number;
  name: string;
  objectType: ObjectType;
  meanAltitudeKm: number | null;
  epoch: string | null;
}

const TYPES: ObjectType[] = ["PAYLOAD", "ROCKET_BODY", "DEBRIS", "UNKNOWN"];

export function OverviewGlobe({ objects, generatedAt }: { objects: GlobeObjectSummary[]; generatedAt: string | null }) {
  const [enabled, setEnabled] = useState<Record<ObjectType, boolean>>({
    PAYLOAD: true,
    ROCKET_BODY: true,
    DEBRIS: true,
    UNKNOWN: true,
  });
  const [positions, setPositions] = useState<BatchPositionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [simTime, setSimTime] = useState<Date | null>(null);

  const loadPositions = useCallback(async (time?: Date) => {
    const ids = objects.map((object) => object.noradId);
    if (ids.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/positions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, ...(time ? { time: time.toISOString() } : {}) }),
      });
      const payload = (await response.json()) as BatchPositionResult & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Propagation failed");
      setPositions(payload);
      setSimTime(new Date(payload.time));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Propagation failed");
    } finally {
      setLoading(false);
    }
  }, [objects]);

  useEffect(() => {
    queueMicrotask(() => void loadPositions());
  }, [loadPositions]);

  const markers = useMemo<GlobeMarker[]>(() => {
    if (!positions) return [];
    const byId = new Map(positions.positions.map((position) => [position.noradId, position]));
    const result: GlobeMarker[] = [];
    for (const object of objects) {
      if (!enabled[object.objectType]) continue;
      const position = byId.get(object.noradId);
      if (!position) continue;
      result.push({
        noradId: object.noradId,
        name: object.name,
        color: OBJECT_COLORS[object.objectType],
        position: ecefToScene(position.x, position.y, position.z),
        altitudeKm: position.altitudeKm,
        latitude: position.latitude,
        longitude: position.longitude,
      });
    }
    return result;
  }, [objects, positions, enabled]);

  const selected = markers.find((marker) => marker.noradId === selectedId) ?? null;
  const generatedTime = generatedAt ? new Date(generatedAt).toISOString().slice(0, 19).replace("T", " ") : null;

  if (objects.length === 0) {
    return (
      <div className="relative h-full min-h-[420px] grid-noise">
        <GlobeView markers={[]} selectedId={null} onSelect={() => {}} />
        <div className="pointer-events-none absolute inset-x-0 bottom-6 mx-auto w-max max-w-[90%] rounded-[3px] border border-line bg-void/85 px-4 py-3 text-center">
          <div className="text-[12px] text-slate-200">No orbital elements available</div>
          <div className="mt-1 text-[11px] text-muted">
            Synchronize the public catalogue to display propagated object positions.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-[420px] grid-noise">
      <GlobeView
        markers={markers}
        selectedId={selectedId}
        onSelect={setSelectedId}
        autoRotate={autoRotate && loading === false}
      />

      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-col gap-1.5">
        <div className="eyebrow pointer-events-auto rounded-[3px] border border-line bg-void/80 px-2 py-1">
          ECI → ECEF · {markers.length} OBJECTS SHOWN
        </div>
        {simTime ? (
          <div className="num pointer-events-auto rounded-[3px] border border-line bg-void/80 px-2 py-1 text-[10px] text-slate-300">
            T {simTime.toISOString().slice(0, 19)}Z
          </div>
        ) : null}
      </div>

      <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => setAutoRotate((value) => !value)}>
          {autoRotate ? <Pause className="size-3" /> : <Play className="size-3" />}
          {autoRotate ? "HOLD ROTATION" : "AUTO ROTATE"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void loadPositions(new Date())} disabled={loading}>
          <Crosshair className="size-3" />
          {loading ? "PROPAGATING…" : "RECOMPUTE NOW"}
        </Button>
      </div>

      {error ? (
        <div className="absolute bottom-3 left-3 z-10 rounded-[3px] border border-danger/40 bg-void/90 px-2.5 py-1.5 text-[11px] text-danger">
          {error}
        </div>
      ) : null}

      <div className="absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setEnabled((current) => ({ ...current, [type]: !current[type] }))}
              className={cn(
                "flex items-center gap-1.5 rounded-[3px] border px-2 py-1 font-mono text-[10px] tracking-wide transition-opacity",
                enabled[type] ? "border-line-strong bg-void/80 text-slate-200" : "border-line bg-void/60 text-muted opacity-45",
              )}
            >
              <span className="size-1.5 rounded-full" style={{ background: OBJECT_COLORS[type] }} />
              {OBJECT_LABELS[type].toUpperCase()}
            </button>
          ))}
        </div>
        <div className="rounded-[3px] border border-line bg-void/85 px-2 py-1 font-mono text-[10px] text-muted">
          GP EPOCH BASE {generatedTime ?? "—"} UTC · ESTIMATED POSITIONS
        </div>
      </div>

      {selected ? (
        <div className="absolute bottom-16 left-3 z-20 w-[248px] rounded-[3px] border border-accent/40 bg-surface-2/95 p-3 shadow-2xl">
          <div className="eyebrow mb-1">SELECTED OBJECT</div>
          <div className="truncate text-[12px] font-medium text-slate-100">{selected.name}</div>
          <div className="num mt-1 text-[11px] text-accent">NORAD {selected.noradId}</div>
          <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-[10px] text-muted">
            <dt>ALT</dt>
            <dd className="text-right text-slate-200">{formatFixed(selected.altitudeKm, 0)} km</dd>
            <dt>LAT</dt>
            <dd className="text-right text-slate-200">{formatFixed(selected.latitude, 2)}°</dd>
            <dt>LON</dt>
            <dd className="text-right text-slate-200">{formatFixed(selected.longitude, 2)}°</dd>
          </dl>
          <Link
            href={`/tracker?object=${selected.noradId}`}
            className="mt-2.5 block border-t border-line pt-2 text-[11px] text-accent hover:underline"
          >
            OPEN IN LIVE TRACKER →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
