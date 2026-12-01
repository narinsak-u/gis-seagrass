import type { SiteGeometry } from "./types";

export function parseSiteGeometryCoordinates(input: string): SiteGeometry {
  const polygons = input
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((part) => {
      const positions = part
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const values = line.split(",").map((value) => value.trim());
          if (values.length !== 2 || values.some((value) => value === "")) {
            throw new Error("Enter longitude,latitude pairs, with a blank line between polygon areas.");
          }
          const longitude = Number(values[0]!);
          const latitude = Number(values[1]!);
          if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
            throw new Error("Enter longitude,latitude pairs, with a blank line between polygon areas.");
          }
          if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
            throw new Error("Coordinates must be WGS84 longitude and latitude.");
          }
          return [longitude, latitude] as [number, number];
        });

      if (positions.length < 4) throw new Error("Enter at least three vertices and repeat the first pair to close each ring.");
      const first = positions[0]!;
      const last = positions.at(-1)!;
      if (first[0] !== last[0] || first[1] !== last[1]) {
        throw new Error("Close each polygon ring by repeating its first coordinate.");
      }
      return [positions];
    });

  if (polygons.length === 1) return { type: "Polygon", coordinates: polygons[0]! };
  return { type: "MultiPolygon", coordinates: polygons };
}
