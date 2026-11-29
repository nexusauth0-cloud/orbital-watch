import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "ORBITAL WATCH — Orbital Debris Intelligence",
    template: "%s · ORBITAL WATCH",
  },
  description:
    "Monitoring Earth's orbital environment with public catalogue data. Search, inspect and visualize catalogued satellites, rocket bodies and debris.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
