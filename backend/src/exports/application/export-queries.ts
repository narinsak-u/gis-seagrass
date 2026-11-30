import { ApplicationError } from '../../shared';
import { deriveSiteStatus, type PublicSiteSummary, type SiteStatus } from '../../sites';
import { isStrictCalendarDate } from '../../surveys';
import { serializeCsv, type CsvColumn } from './csv-serializer';
import type {
  ExportReadRepository,
  SiteCsvExportRow,
  SiteGeoJsonExportFilters,
  SiteGeoJsonGeometry,
  SurveyCsvExportFilters,
  SurveyCsvExportRow,
} from './export-read.repository';

export const CSV_EXPORT_LIMIT = 10_000;
export const GEOJSON_EXPORT_LIMIT = 2_000;

export interface SiteGeoJsonExportFeature {
  type: 'Feature';
  geometry: SiteGeoJsonGeometry;
  properties: PublicSiteSummary;
}

export interface SiteGeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: SiteGeoJsonExportFeature[];
}

interface SiteCsvOutputRow {
  code: string;
  name: string;
  province_code: string;
  area_rai: number;
  version: number;
  siteStatus: SiteStatus;
}

const SITE_CSV_COLUMNS: readonly CsvColumn<SiteCsvOutputRow>[] = [
  { header: 'code', kind: 'text', value: (row) => row.code },
  { header: 'name', kind: 'text', value: (row) => row.name },
  { header: 'province_code', kind: 'text', value: (row) => row.province_code },
  { header: 'area_rai', kind: 'numeric', value: (row) => row.area_rai },
  { header: 'version', kind: 'numeric', value: (row) => row.version },
  { header: 'siteStatus', kind: 'text', value: (row) => row.siteStatus },
];

const SURVEY_CSV_COLUMNS: readonly CsvColumn<SurveyCsvExportRow>[] = [
  { header: 'site_code', kind: 'text', value: (row) => row.site_code },
  { header: 'survey_id', kind: 'numeric', value: (row) => row.survey_id },
  { header: 'surveyed_on', kind: 'text', value: (row) => row.surveyed_on },
  { header: 'cover_percent', kind: 'numeric', value: (row) => row.cover_percent },
  { header: 'lon', kind: 'numeric', value: (row) => row.lon },
  { header: 'lat', kind: 'numeric', value: (row) => row.lat },
  { header: 'species', kind: 'text', value: (row) => [...row.species].sort().join('|') },
];

function validateOptionalExportDateRange(from?: string, to?: string): { from?: string; to?: string } {
  if (from === undefined && to === undefined) {
    return { from: undefined, to: undefined };
  }
  if (from === undefined || to === undefined || !isStrictCalendarDate(from) || !isStrictCalendarDate(to) || from > to) {
    throw new ApplicationError('VALIDATION_ERROR', 'Validation failed');
  }
  return { from, to };
}

function assertWithinRowLimit<TRow>(rows: readonly TRow[], limit: number): void {
  if (rows.length > limit) {
    throw new ApplicationError('EXPORT_LIMIT_EXCEEDED', 'Export limit exceeded', { limit });
  }
}

/**
 * Application queries for bounded CSV exports.
 */
export class ExportQueries {
  constructor(private readonly repository: ExportReadRepository) {}

  async sitesCsv(province?: string): Promise<string> {
    const rows: SiteCsvExportRow[] = await this.repository.listSitesForCsv(province, CSV_EXPORT_LIMIT + 1);
    assertWithinRowLimit(rows, CSV_EXPORT_LIMIT);
    return serializeCsv(
      SITE_CSV_COLUMNS,
      rows.map((row) => ({
        code: row.code,
        name: row.name,
        province_code: row.province_code,
        area_rai: row.area_rai,
        version: row.version,
        siteStatus: deriveSiteStatus(row.coverPercentages),
      })),
    );
  }

  async surveysCsv(filters: SurveyCsvExportFilters): Promise<string> {
    const { from, to } = validateOptionalExportDateRange(filters.from, filters.to);
    const rows = await this.repository.listSurveysForCsv(
      { province: filters.province, from, to },
      CSV_EXPORT_LIMIT + 1,
    );
    assertWithinRowLimit(rows, CSV_EXPORT_LIMIT);
    return serializeCsv(SURVEY_CSV_COLUMNS, rows);
  }

  async sitesGeoJson(filters: SiteGeoJsonExportFilters): Promise<SiteGeoJsonFeatureCollection> {
    if (!filters.bbox && !filters.province) {
      throw new ApplicationError('VALIDATION_ERROR', 'Validation failed');
    }
    const rows = await this.repository.listSitesForGeoJson(filters, GEOJSON_EXPORT_LIMIT + 1);
    assertWithinRowLimit(rows, GEOJSON_EXPORT_LIMIT);
    return {
      type: 'FeatureCollection',
      features: rows.map((row) => ({
        type: 'Feature',
        geometry: row.geometry,
        properties: {
          code: row.code,
          name: row.name,
          province_code: row.province_code,
          area_rai: Number(row.area_rai),
          version: row.version,
          siteStatus: deriveSiteStatus(row.coverPercentages),
        },
      })),
    };
  }
}
