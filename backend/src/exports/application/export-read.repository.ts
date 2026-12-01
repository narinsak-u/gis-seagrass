import type { BboxTuple } from '../../sites';

export const EXPORT_READ_REPOSITORY = Symbol('EXPORT_READ_REPOSITORY');

export interface SiteCsvExportRow {
  code: string;
  name: string;
  province_code: string;
  area_rai: number;
  version: number;
  coverPercentages: readonly number[];
}

export interface SiteGeoJsonGeometry {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

export interface SiteGeoJsonExportFilters {
  bbox?: BboxTuple;
  province?: string;
}

export interface SiteGeoJsonExportRow extends SiteCsvExportRow {
  geometry: SiteGeoJsonGeometry;
}

export interface SurveyCsvExportFilters {
  province?: string;
  from?: string;
  to?: string;
}

export interface SurveyCsvExportRow {
  site_code: string;
  survey_id: string;
  surveyed_on: string;
  cover_percent: number;
  lon: number;
  lat: number;
  species: readonly string[];
}

export interface ExportReadRepository {
  listSitesForCsv(province: string | undefined, limit: number): Promise<SiteCsvExportRow[]>;
  listSurveysForCsv(filters: SurveyCsvExportFilters, limit: number): Promise<SurveyCsvExportRow[]>;
  listSitesForGeoJson(filters: SiteGeoJsonExportFilters, limit: number): Promise<SiteGeoJsonExportRow[]>;
}
