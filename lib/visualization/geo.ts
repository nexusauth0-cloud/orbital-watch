import { EARTH_RADIUS_KM } from "@/lib/orbital/elements";

/** ECEF (x, y, z) -> three.js scene coordinates with a +Z-up Earth texture. */
export function ecefToScene(x: number, y: number, z: number, scale = 1 / EARTH_RADIUS_KM): [number, number, number] {
  return [x * scale, z * scale, 0 - y * scale];
}

export function geodeticToScene(latitudeDeg: number, longitudeDeg: number, altitudeKm: number, radius = 1): [number, number, number] {
  const lat = (latitudeDeg * Math.PI) / 180;
  const lon = (longitudeDeg * Math.PI) / 180;
  const r = radius + altitudeKm / EARTH_RADIUS_KM;
  // ECEF (east axis y) maps to scene -z; ECEF north axis z maps to scene +y.
  return [r * Math.cos(lat) * Math.cos(lon), r * Math.sin(lat), 0 - r * Math.cos(lat) * Math.sin(lon)];
}
