import type { BboxTuple } from '../../sites';

export interface ReferenceGeoJsonRow {
  sourceRow: number;
  sourceFile: string;
  density: string;
  geometry: { type: 'MultiPolygon'; coordinates: number[][][][] };
}

export interface ReferenceGeoJsonRepository {
  withinBbox(bbox: BboxTuple, zoom: number): Promise<ReferenceGeoJsonRow[]>;
}

export const REFERENCE_GEOJSON_REPOSITORY = Symbol('REFERENCE_GEOJSON_REPOSITORY');
