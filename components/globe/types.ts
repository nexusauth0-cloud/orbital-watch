export interface GlobeMarker {
  noradId: number;
  name: string;
  color: string;
  position: [number, number, number];
  altitudeKm: number;
  latitude: number;
  longitude: number;
}
