import type { BboxTuple } from '../../sites';

export interface ReferenceGeoJsonRow {
  id: number | string;
  sourceFile: string;
  density: string;
  featureCount?: number;
  geometry: { type: 'MultiPolygon'; coordinates: number[][][][] };
}

export interface ReferenceGeoJsonRepository {
  withinBbox(bbox: BboxTuple, zoom: number): Promise<ReferenceGeoJsonRow[]>;
}

export const REFERENCE_GEOJSON_REPOSITORY = Symbol('REFERENCE_GEOJSON_REPOSITORY');
