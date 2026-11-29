"use client";

import { useState, type ReactNode } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

export function ShellChrome({ children, lastSync }: { children: ReactNode; lastSync: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Sidebar open={open} onClose={() => setOpen(false)} lastSync={lastSync} />
      <div className="lg:pl-[248px]">
        <Topbar lastSync={lastSync} onMenu={() => setOpen(true)} />
        {children}
      </div>
    </>
  );
}
