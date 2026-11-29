"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, RefreshCw } from "lucide-react";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { formatRelative } from "@/lib/utils";
import { SyncButton } from "@/components/dashboard/sync-button";

function UtcClock() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setNow(new Date().toISOString().slice(11, 19));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="hidden items-center gap-2 border-l border-line pl-4 sm:flex">
      <span className="eyebrow">UTC</span>
      <span className="num text-[12px] text-slate-200">{now ?? "--:--:--"}</span>
    </div>
  );
}

export function Topbar({ lastSync, onMenu }: { lastSync: string | null; onMenu: () => void }) {
  const pathname = usePathname();
  const title = NAV_ITEMS.find((item) => item.href === pathname)?.label ?? "Overview";

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-void/90 px-4 backdrop-blur-md sm:px-6">
      <button type="button" onClick={onMenu} className="p-1 text-muted hover:text-slate-100 lg:hidden" aria-label="Open navigation">
        <Menu className="size-5" />
      </button>
      <div className="min-w-0">
        <div className="eyebrow">ORBITAL WATCH / {title.toUpperCase()}</div>
        <div className="truncate text-[13px] font-semibold text-slate-100 lg:hidden">ORBITAL WATCH</div>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <div className="hidden items-center gap-1.5 md:flex">
          <RefreshCw className="size-3 text-muted" />
          <span className="font-mono text-[10px] text-muted">
            {lastSync ? `CATALOGUE ${formatRelative(lastSync)}` : "NO CATALOGUE SYNC"}
          </span>
        </div>
        <UtcClock />
        <SyncButton compact />
        <div className="hidden items-center gap-2 rounded-[3px] border border-line px-2.5 py-1.5 sm:flex">
          <span className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_#74e2a6]" />
          <span className="font-mono text-[10px] tracking-wider text-slate-300">SYSTEM NOMINAL</span>
        </div>
      </div>
    </header>
  );
}
