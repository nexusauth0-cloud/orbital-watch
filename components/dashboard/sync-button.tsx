"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { useSyncToken } from "@/components/dashboard/sync-token-context";
import { Button } from "@/components/ui/primitives";

export function SyncButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const syncToken = useSyncToken();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sync() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/sync", {
        method: "POST",
        headers: syncToken ? { "x-orbital-watch-sync-token": syncToken } : undefined,
      });
      const payload = (await response.json()) as { ok?: boolean; error?: string; failedGroups?: string[] };
      if (!response.ok || !payload.ok) {
        setError(payload.error ?? `Synchronization failed (HTTP ${response.status})`);
        return;
      }
      router.refresh();
    } catch {
      setError("Synchronization request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="relative inline-flex">
      <Button
        variant={compact ? "ghost" : "primary"}
        size={compact ? "sm" : "md"}
        onClick={sync}
        disabled={busy}
        title="Synchronize catalogue from CelesTrak"
      >
        <RefreshCw className={`size-3.5 ${busy ? "ow-spin" : ""}`} />
        {compact ? (busy ? "SYNCING" : "SYNC") : busy ? "Synchronizing catalogue…" : "Synchronize catalogue"}
      </Button>
      {error ? (
        <span
          role="alert"
          className="absolute right-0 top-full z-50 mt-2 flex w-max max-w-[280px] items-start gap-1.5 rounded-[3px] border border-danger/40 bg-surface-2 px-2.5 py-2 text-[11px] text-danger shadow-xl"
        >
          <TriangleAlert className="mt-0.5 size-3 shrink-0" />
          {error}
        </span>
      ) : null}
    </span>
  );
}
