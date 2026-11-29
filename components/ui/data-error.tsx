import { AlertTriangle } from "lucide-react";

/** Non-secret, non-sensitive banner shown when a database read fails. */
export function DataError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      data-testid="data-error"
      className="flex items-start gap-2.5 rounded-[3px] border border-danger/40 bg-danger/10 px-3 py-2.5 text-[11px] leading-relaxed text-danger"
    >
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
