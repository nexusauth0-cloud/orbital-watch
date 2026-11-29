import type { ReactNode } from "react";
import { loadShellLastSync } from "@/lib/data/app-data";
import { createSyncToken } from "@/lib/sync-token";
import { Sidebar } from "@/components/layout/sidebar";
import { ShellChrome } from "@/components/layout/shell-chrome";

export async function AppShell({ children }: { children: ReactNode }) {
  const lastSync = await loadShellLastSync();
  return (
    <div className="min-h-screen">
      <ShellChrome lastSync={lastSync} syncToken={createSyncToken()}>
        <main className="mx-auto w-full max-w-[1800px] px-4 py-5 sm:px-6 sm:py-6">{children}</main>
      </ShellChrome>
    </div>
  );
}

export { Sidebar };
