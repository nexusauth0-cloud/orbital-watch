import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type BadgeTone = "neutral" | "accent" | "signal" | "warn" | "danger";

const badgeTones: Record<BadgeTone, string> = {
  neutral: "border-line-strong bg-white/[0.03] text-slate-300",
  accent: "border-accent/30 bg-accent/10 text-accent",
  signal: "border-signal/30 bg-signal/10 text-signal",
  warn: "border-warn/30 bg-warn/10 text-warn",
  danger: "border-danger/30 bg-danger/10 text-danger",
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 font-mono text-[10px] tracking-wider uppercase",
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "border-accent/50 bg-accent/15 text-accent hover:bg-accent/25",
  secondary: "border-line-strong bg-white/[0.03] text-slate-200 hover:border-accent/40 hover:text-accent",
  ghost: "border-transparent text-muted hover:bg-white/5 hover:text-slate-100",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
}) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[3px] border font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "px-2.5 py-1.5 text-[11px]" : "px-3.5 py-2 text-xs",
        buttonVariants[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Metric({
  label,
  value,
  note,
  tone = "default",
}: {
  label: string;
  value: string;
  note?: string;
  tone?: "default" | "accent" | "signal" | "warn";
}) {
  const valueTone = {
    default: "text-slate-100",
    accent: "text-accent",
    signal: "text-signal",
    warn: "text-warn",
  }[tone];
  return (
    <div className="min-w-0 border-l border-line pl-3 first:border-l-0 first:pl-0">
      <div className="eyebrow truncate">{label}</div>
      <div className={cn("num mt-1.5 text-xl leading-none font-semibold tracking-tight", valueTone)}>
        {value}
      </div>
      {note ? <div className="mt-1.5 truncate text-[10px] text-muted">{note}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-[160px] flex-col items-center justify-center px-6 text-center">
      {icon ? <div className="mb-3 text-line-strong">{icon}</div> : null}
      <div className="text-[13px] font-medium text-slate-200">{title}</div>
      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function StatusDot({ tone = "neutral" }: { tone?: BadgeTone }) {
  const color = {
    neutral: "bg-slate-500",
    accent: "bg-accent",
    signal: "bg-signal",
    warn: "bg-warn",
    danger: "bg-danger",
  }[tone];
  return <span className={cn("inline-block size-1.5 rounded-full", color)} />;
}

export function Bar({ value, max, tone = "accent" }: { value: number; max: number; tone?: BadgeTone }) {
  const color = {
    neutral: "bg-slate-400",
    accent: "bg-accent",
    signal: "bg-signal",
    warn: "bg-warn",
    danger: "bg-danger",
  }[tone];
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
      <div className={cn("h-full rounded-full transition-[width] duration-500", color)} style={{ width: `${pct}%` }} />
    </div>
  );
}
