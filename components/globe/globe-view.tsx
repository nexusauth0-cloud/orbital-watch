"use client";

import dynamic from "next/dynamic";
import type { GlobeMarker } from "@/components/globe/types";

const GlobeCanvas = dynamic(() => import("@/components/globe/globe-canvas"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 grid-noise opacity-40" />,
});

export function GlobeView(props: {
  markers: GlobeMarker[];
  selectedId: number | null;
  onSelect: (noradId: number) => void;
  orbitPath?: Array<[number, number, number]> | null;
  showGrid?: boolean;
  autoRotate?: boolean;
  focusTarget?: [number, number, number] | null;
}) {
  return <GlobeCanvas {...props} />;
}
