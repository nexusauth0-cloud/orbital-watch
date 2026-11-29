import type { Metadata } from "next";
import { ConjunctionMonitor } from "@/components/conjunctions/conjunction-monitor";

export const metadata: Metadata = { title: "Conjunction Monitor" };
export const dynamic = "force-dynamic";

export default function ConjunctionsPage() {
  return (
    <div className="space-y-4">
      <div className="border-b border-line pb-4">
        <div className="eyebrow mb-1.5">INTELLIGENCE / CONJUNCTION MONITOR</div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-50">Preliminary proximity screening</h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted">
          Geometric screening of catalogued objects. This is not a verified collision assessment and reports no risk
          probability.
        </p>
      </div>
      <ConjunctionMonitor />
    </div>
  );
}
