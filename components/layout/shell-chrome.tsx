"use client";

import { useState, type ReactNode } from "react";
import { SyncTokenContext } from "@/components/dashboard/sync-token-context";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

export function ShellChrome({
  children,
  lastSync,
  syncToken,
}: {
  children: ReactNode;
  lastSync: string | null;
  syncToken: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <SyncTokenContext.Provider value={syncToken}>
      <Sidebar open={open} onClose={() => setOpen(false)} lastSync={lastSync} />
      <div className="lg:pl-[248px]">
        <Topbar lastSync={lastSync} onMenu={() => setOpen(true)} />
        {children}
      </div>
    </SyncTokenContext.Provider>
  );
}
