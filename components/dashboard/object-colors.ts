import type { ObjectType } from "@/lib/types";

export const OBJECT_COLORS: Record<ObjectType, string> = {
  PAYLOAD: "#55d6e6",
  ROCKET_BODY: "#e9be74",
  DEBRIS: "#f27e8d",
  UNKNOWN: "#8aa0ac",
};

export const OBJECT_LABELS: Record<ObjectType, string> = {
  PAYLOAD: "Payloads",
  ROCKET_BODY: "Rocket bodies",
  DEBRIS: "Debris",
  UNKNOWN: "Unclassified",
};
