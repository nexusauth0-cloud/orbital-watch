import {
  Activity,
  CalendarClock,
  Database,
  Globe2,
  Orbit,
  Radar,
  Settings,
  ShieldAlert,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: typeof Orbit;
  group: "OPERATIONS" | "INTELLIGENCE" | "SYSTEM";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", icon: Activity, group: "OPERATIONS" },
  { href: "/tracker", label: "Live Tracker", icon: Globe2, group: "OPERATIONS" },
  { href: "/catalogue", label: "Object Catalogue", icon: Database, group: "OPERATIONS" },
  { href: "/analytics", label: "Orbital Analytics", icon: Orbit, group: "INTELLIGENCE" },
  { href: "/conjunctions", label: "Conjunction Monitor", icon: Radar, group: "INTELLIGENCE" },
  { href: "/events", label: "Events", icon: CalendarClock, group: "INTELLIGENCE" },
  { href: "/settings", label: "Settings", icon: Settings, group: "SYSTEM" },
];

export const SYSTEM_BADGE_ICON = ShieldAlert;
