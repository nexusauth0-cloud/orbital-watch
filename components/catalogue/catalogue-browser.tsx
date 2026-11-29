"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { Badge, Button } from "@/components/ui/primitives";
import { OBJECT_COLORS, OBJECT_LABELS } from "@/components/dashboard/object-colors";
import { cn, formatFixed, formatRelative } from "@/lib/utils";
import type { ObjectType, OrbitClass } from "@/lib/types";

interface CatalogItem {
  noradId: number;
  name: string;
  objectType: ObjectType;
  owner: string | null;
  internationalDesignator: string | null;
  opsStatus: string;
  derived: { meanAltitudeKm: number; periodMinutes: number; orbitClass: OrbitClass } | null;
  elements: { epoch: string; inclination: number; eccentricity: number; meanMotion: number } | null;
}

interface CatalogResponse {
  items: CatalogItem[];
  total: number;
  page: number;
  limit: number;
  syncedAt: string | null;
  error?: string;
}

const TYPE_OPTIONS: Array<{ value: ObjectType | ""; label: string }> = [
  { value: "", label: "All types" },
  ...(Object.keys(OBJECT_LABELS) as ObjectType[]).map((type) => ({ value: type, label: OBJECT_LABELS[type] })),
];

const SORT_OPTIONS = [
  { value: "noradId", label: "NORAD ID" },
  { value: "name", label: "Name" },
  { value: "altitude", label: "Mean altitude" },
  { value: "inclination", label: "Inclination" },
  { value: "period", label: "Period" },
  { value: "epoch", label: "GP epoch" },
];

export function CatalogueBrowser() {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [orbit, setOrbit] = useState("");
  const [minAltitude, setMinAltitude] = useState("");
  const [maxAltitude, setMaxAltitude] = useState("");
  const [sort, setSort] = useState("noradId");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      sort,
      order,
      page: String(page),
      limit: "50",
    });
    if (query) params.set("q", query);
    if (type) params.set("type", type);
    if (orbit) params.set("orbit", orbit);
    if (minAltitude) params.set("minAltitude", minAltitude);
    if (maxAltitude) params.set("maxAltitude", maxAltitude);
    try {
      const response = await fetch(`/api/catalog?${params.toString()}`);
      const payload = (await response.json()) as CatalogResponse;
      if (!response.ok) throw new Error(payload.error ?? "Catalogue query failed");
      setData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Catalogue query failed");
    } finally {
      setLoading(false);
    }
  }, [query, type, orbit, minAltitude, maxAltitude, sort, order, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 220);
    return () => window.clearTimeout(timer);
  }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="space-y-4">
      <div className="panel p-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <label className="relative sm:col-span-2 lg:col-span-2">
            <span className="eyebrow mb-1.5 block">SEARCH</span>
            <Search className="pointer-events-none absolute bottom-2.5 left-2.5 size-3.5 text-muted" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Name, NORAD ID or international designator"
              className="w-full rounded-[3px] border border-line bg-void/70 py-2 pl-8 pr-2 text-xs text-slate-100 outline-none placeholder:text-muted/70 focus:border-accent/60"
            />
          </label>
          <label>
            <span className="eyebrow mb-1.5 block">TYPE</span>
            <select value={type} onChange={(event) => { setType(event.target.value); setPage(1); }} className="w-full rounded-[3px] border border-line bg-void/70 px-2 py-2 text-xs text-slate-200 outline-none focus:border-accent/60">
              {TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label>
            <span className="eyebrow mb-1.5 block">ORBIT</span>
            <select value={orbit} onChange={(event) => { setOrbit(event.target.value); setPage(1); }} className="w-full rounded-[3px] border border-line bg-void/70 px-2 py-2 text-xs text-slate-200 outline-none focus:border-accent/60">
              <option value="">All orbits</option>
              {["LEO", "MEO", "GEO", "HEO", "OTHER"].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>
            <span className="eyebrow mb-1.5 block">MIN ALT (KM)</span>
            <input type="number" value={minAltitude} onChange={(event) => { setMinAltitude(event.target.value); setPage(1); }} placeholder="—" className="num w-full rounded-[3px] border border-line bg-void/70 px-2 py-2 text-xs text-slate-100 outline-none focus:border-accent/60" />
          </label>
          <label>
            <span className="eyebrow mb-1.5 block">MAX ALT (KM)</span>
            <input type="number" value={maxAltitude} onChange={(event) => { setMaxAltitude(event.target.value); setPage(1); }} placeholder="—" className="num w-full rounded-[3px] border border-line bg-void/70 px-2 py-2 text-xs text-slate-100 outline-none focus:border-accent/60" />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="eyebrow mr-1">SORT</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)} className="rounded-[3px] border border-line bg-void/70 px-2 py-1.5 font-mono text-[10px] text-slate-200 outline-none focus:border-accent/60">
            {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <Button size="sm" variant="ghost" onClick={() => setOrder((value) => value === "asc" ? "desc" : "asc")}>
            {order === "asc" ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            {order === "asc" ? "ASC" : "DESC"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => { setQuery(""); setType(""); setOrbit(""); setMinAltitude(""); setMaxAltitude(""); setSort("noradId"); setPage(1); }}>
            RESET
          </Button>
          <div className="ml-auto font-mono text-[10px] text-muted">
            {loading ? "QUERYING…" : data ? `${data.total.toLocaleString()} MATCHES` : "—"}
          </div>
        </div>
      </div>

      {error ? <div className="rounded-[3px] border border-danger/40 bg-danger/5 p-3 text-xs text-danger">{error}</div> : null}

      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left">
            <thead className="border-b border-line bg-surface-2/60">
              <tr className="eyebrow">
                <th className="px-3 py-2.5 font-normal">NORAD</th>
                <th className="px-3 py-2.5 font-normal">OBJECT</th>
                <th className="px-3 py-2.5 font-normal">CLASS</th>
                <th className="px-3 py-2.5 font-normal">OWNER</th>
                <th className="px-3 py-2.5 text-right font-normal">ALT KM</th>
                <th className="px-3 py-2.5 text-right font-normal">INC °</th>
                <th className="px-3 py-2.5 text-right font-normal">PERIOD MIN</th>
                <th className="px-3 py-2.5 text-right font-normal">GP EPOCH</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {(data?.items ?? []).map((item) => (
                <tr key={item.noradId} className={cn("text-[11px] transition-colors hover:bg-accent/[0.04]", item.objectType === "DEBRIS" && "bg-danger/[0.015]")}>
                  <td className="num px-3 py-2.5 text-accent">
                    <Link href={`/catalogue/${item.noradId}`} className="hover:underline">{item.noradId}</Link>
                  </td>
                  <td className="max-w-[300px] truncate px-3 py-2.5 text-slate-200">
                    <Link href={`/catalogue/${item.noradId}`} className="hover:text-accent">{item.name}</Link>
                    {item.internationalDesignator ? <span className="ml-2 font-mono text-[9px] text-muted">{item.internationalDesignator}</span> : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                      <span className="size-1.5 rounded-full" style={{ background: OBJECT_COLORS[item.objectType] }} />
                      {item.objectType.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-400">{item.owner ?? "—"}</td>
                  <td className="num px-3 py-2.5 text-right text-slate-300">{item.derived ? formatFixed(item.derived.meanAltitudeKm, 0) : "—"}</td>
                  <td className="num px-3 py-2.5 text-right text-slate-300">{item.elements ? formatFixed(item.elements.inclination, 2) : "—"}</td>
                  <td className="num px-3 py-2.5 text-right text-slate-300">{item.derived ? formatFixed(item.derived.periodMinutes, 1) : "—"}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-[10px] text-muted">
                    {item.elements ? formatRelative(item.elements.epoch) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && data.items.length === 0 ? (
            <div className="py-12 text-center font-mono text-[11px] text-muted">NO OBJECTS MATCH THE CURRENT FILTERS</div>
          ) : null}
        </div>
        <div className="flex items-center justify-between border-t border-line px-3 py-2.5">
          <Badge>PAGE {page} / {pages}</Badge>
          <div className="flex gap-2">
            <Button size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>PREVIOUS</Button>
            <Button size="sm" disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)}>NEXT</Button>
          </div>
        </div>
      </div>
      {data?.syncedAt ? (
        <div className="text-right font-mono text-[10px] text-muted">CATALOGUE SYNC {formatRelative(data.syncedAt)}</div>
      ) : null}
    </div>
  );
}
