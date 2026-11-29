import type { Metadata } from "next";
import { CatalogueBrowser } from "@/components/catalogue/catalogue-browser";
import { loadCataloguePageData } from "@/lib/data/app-data";
import { DataError } from "@/components/ui/data-error";
import { formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Object Catalogue" };
export const dynamic = "force-dynamic";

export default async function CataloguePage() {
  const { data: stats, error } = await loadCataloguePageData();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="eyebrow mb-1.5">OPERATIONS / OBJECT CATALOGUE</div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-50">Catalogued orbital objects</h1>
          <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted">
            Search and filter objects with published GP elements. Unavailable values are shown as dashes rather than zeros.
          </p>
        </div>
        <div className="font-mono text-[10px] text-muted">
          {formatNumber(stats.totalObjects)} OBJECTS WITH ELEMENTS · {formatNumber(stats.cataloguedDebris)} CATALOGUED DEBRIS
        </div>
      </div>
      {error ? <DataError message={error} /> : null}
      <CatalogueBrowser />
    </div>
  );
}
