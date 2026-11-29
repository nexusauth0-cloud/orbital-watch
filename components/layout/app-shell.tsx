import type { ReactNode } from "react";
import { readSnapshot } from "@/lib/data/store";
import { Sidebar } from "@/components/layout/sidebar";
import { ShellChrome } from "@/components/layout/shell-chrome";

export async function AppShell({ children }: { children: ReactNode }) {
  const snapshot = await readSnapshot();
  return (
    <div className="min-h-screen">
      <ShellChrome lastSync={snapshot?.generatedAt ?? null}>
        <main className="mx-auto w-full max-w-[1800px] px-4 py-5 sm:px-6 sm:py-6">{children}</main>
      </ShellChrome>
    </div>
  );
}

export { Sidebar };
