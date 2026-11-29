"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "@/components/layout/nav-items";

export function Sidebar({
  open,
  onClose,
  lastSync,
}: {
  open: boolean;
  onClose: () => void;
  lastSync: string | null;
}) {
  const pathname = usePathname();
  const groups = ["OPERATIONS", "INTELLIGENCE", "SYSTEM"] as const;

  return (
    <>
      {open ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={onClose}
        />
      ) : null}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-line bg-surface/95 backdrop-blur-sm transition-transform duration-200 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-line px-4">
          <Link href="/" onClick={onClose} className="flex items-center gap-2.5">
            <span className="relative flex size-7 items-center justify-center rounded-full border border-accent/50">
              <span className="size-3 rounded-full border border-accent/80" />
              <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-accent shadow-[0_0_8px_#55d6e6]" />
            </span>
            <span className="leading-none">
              <span className="block text-[13px] font-semibold tracking-[0.16em] text-slate-100">
                ORBITAL WATCH
              </span>
              <span className="mt-1 block font-mono text-[8px] tracking-[0.14em] text-muted">
                SPACE SITUATIONAL AWARENESS
              </span>
            </span>
          </Link>
          <button type="button" onClick={onClose} className="p-1 text-muted hover:text-slate-100 lg:hidden">
            <X className="size-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-4">
          {groups.map((group) => (
            <div key={group} className="mb-5">
              <div className="eyebrow mb-2 px-2">{group}</div>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                  const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onClose}
                      className={cn(
                        "group flex items-center gap-2.5 rounded-[3px] border-l-2 px-2.5 py-2 text-[12px] transition-colors",
                        active
                          ? "border-accent bg-accent/[0.08] text-accent"
                          : "border-transparent text-slate-400 hover:border-line-strong hover:bg-white/[0.03] hover:text-slate-100",
                      )}
                    >
                      <Icon className={cn("size-4", active ? "text-accent" : "text-muted group-hover:text-slate-300")} />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-line px-4 py-3">
          <div className="eyebrow mb-1.5">DATA MODE</div>
          <div className="font-mono text-[10px] leading-relaxed text-slate-400">
            PUBLIC CATALOGUE · NO SENSOR FEED
          </div>
          <div className="mt-2 font-mono text-[10px] text-muted">
            {lastSync ? `SYNC ${new Date(lastSync).toISOString().slice(0, 16).replace("T", " ")}Z` : "NOT SYNCHRONIZED"}
          </div>
        </div>
      </aside>
    </>
  );
}
