import type { SiteGeometry } from "./types";

export function parsePolygonCoordinates(input: string): Extract<SiteGeometry, { type: "Polygon" }> {
  const positions = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(",").map((value) => value.trim());
      if (parts.length !== 2 || parts.some((value) => value === "")) {
        throw new Error("Enter one longitude,latitude pair per line.");
      }
      const values = parts.map(Number);
      if (!values.every(Number.isFinite)) {
        throw new Error("Enter one longitude,latitude pair per line.");
      }
      const longitude = values[0]!;
      const latitude = values[1]!;
      if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
        throw new Error("Coordinates must be WGS84 longitude and latitude.");
      }
      return [longitude, latitude] as [number, number];
    });

  if (positions.length < 3) throw new Error("Enter at least three polygon vertices.");
  const first = positions[0]!;
  const last = positions.at(-1)!;
  if (first[0] !== last[0] || first[1] !== last[1]) positions.push(first);
  if (positions.length < 4) throw new Error("Enter at least three polygon vertices.");

  return { type: "Polygon", coordinates: [positions] };
}
