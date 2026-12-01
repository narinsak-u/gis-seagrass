import { expect, test } from 'vitest';
import { ApplicationError } from '../../src/shared';
import { ExportQueries } from '../../src/exports/application/export-queries';
import type { ExportReadRepository, SiteCsvExportRow, SurveyCsvExportRow } from '../../src/exports/application/export-read.repository';

function createRepositoryStub(overrides: Partial<ExportReadRepository> = {}): ExportReadRepository {
  return {
    listSitesForCsv: async () => [],
    listSurveysForCsv: async () => [],
    listSitesForGeoJson: async () => [],
    ...overrides,
  };
}

test('ExportQueries.sitesCsv forwards province, requests limit + 1, derives siteStatus, and enforces 10,000-row cap', async () => {
  let capturedProvince: string | undefined;
  let capturedLimit: number | undefined;

  const queries = new ExportQueries(
    createRepositoryStub({
      listSitesForCsv: async (province, limit) => {
        capturedProvince = province;
        capturedLimit = limit;
        return [
          {
            code: 'SITE-01',
            name: '=Bad, "Site"',
            province_code: '81',
            area_rai: 12.5,
            version: 2,
            coverPercentages: [70, 80],
          },
          {
            code: 'SITE-02',
            name: 'Empty Site',
            province_code: '81',
            area_rai: 5,
            version: 1,
            coverPercentages: [],
          },
        ];
      },
    }),
  );

  const csv = await queries.sitesCsv('81');
  expect(capturedProvince).toBe('81');
  expect(capturedLimit).toBe(10_001);
  expect(csv).toBe(
    '\uFEFFcode,name,province_code,area_rai,version,siteStatus\r\n'
    + 'SITE-01,"\'=Bad, ""Site""",81,12.5,2,very_good\r\n'
    + 'SITE-02,Empty Site,81,5,1,no_data\r\n',
  );

  const atLimitRows: SiteCsvExportRow[] = Array.from({ length: 10_000 }, (_, i) => ({
    code: `S-${i}`,
    name: `Site ${i}`,
    province_code: '81',
    area_rai: 1,
    version: 1,
    coverPercentages: [],
  }));
  const atLimitQueries = new ExportQueries(
    createRepositoryStub({ listSitesForCsv: async () => atLimitRows }),
  );
  await expect(atLimitQueries.sitesCsv()).resolves.toContain('\uFEFFcode,name,province_code,area_rai,version,siteStatus\r\n');

  const overLimitRows: SiteCsvExportRow[] = [
    ...atLimitRows,
    { code: 'S-10000', name: 'Overflow', province_code: '81', area_rai: 1, version: 1, coverPercentages: [] },
  ];
  const overLimitQueries = new ExportQueries(
    createRepositoryStub({ listSitesForCsv: async () => overLimitRows }),
  );
  await expect(overLimitQueries.sitesCsv()).rejects.toMatchObject({
    code: 'EXPORT_LIMIT_EXCEEDED',
    details: { limit: 10_000 },
  });
});

test('ExportQueries.surveysCsv validates date pairs, allows >120-month or omitted ranges, sorts species, and enforces 10,000-row cap', async () => {
  const calls: Array<{ filters: unknown; limit: number }> = [];
  const queries = new ExportQueries(
    createRepositoryStub({
      listSurveysForCsv: async (filters, limit) => {
        calls.push({ filters, limit });
        return [
          {
            site_code: '+SITE-1',
            survey_id: '99',
            surveyed_on: '2026-03-10',
            cover_percent: 45.25,
            lon: -98.12345,
            lat: 7.65432,
            species: ['TH', 'EA', 'CS'],
          },
          {
            site_code: 'SITE-2',
            survey_id: '98',
            surveyed_on: '2010-01-01',
            cover_percent: 0,
            lon: 100.5,
            lat: 8.2,
            species: [],
          },
        ];
      },
    }),
  );

  const allHistoryCsv = await queries.surveysCsv({ province: '81' });
  expect(calls[0]).toStrictEqual({
    filters: { province: '81', from: undefined, to: undefined },
    limit: 10_001,
  });
  expect(allHistoryCsv).toBe(
    '\uFEFFsite_code,survey_id,surveyed_on,cover_percent,lon,lat,species\r\n'
    + "'+SITE-1,99,2026-03-10,45.25,-98.12345,7.65432,CS|EA|TH\r\n"
    + 'SITE-2,98,2010-01-01,0,100.5,8.2,\r\n',
  );

  // >120 months is valid for surveys.csv (unlike dashboard)
  await expect(queries.surveysCsv({ from: '2010-01-01', to: '2026-12-31' })).resolves.toContain('SITE-2,98');

  // Half-specified, non-calendar, and reversed ranges fail with VALIDATION_ERROR
  for (const bad of [
    { from: '2026-01-01' },
    { to: '2026-01-31' },
    { from: '2026-02-29', to: '2026-03-01' },
    { from: '2026-03-02', to: '2026-03-01' },
  ]) {
    await expect(queries.surveysCsv(bad)).rejects.toBeInstanceOf(ApplicationError);
    await expect(queries.surveysCsv(bad)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  }

  const overLimitRows: SurveyCsvExportRow[] = Array.from({ length: 10_001 }, (_, i) => ({
    site_code: 'SITE-1',
    survey_id: String(i + 1),
    surveyed_on: '2026-01-01',
    cover_percent: 50,
    lon: 100,
    lat: 10,
    species: [],
  }));
  const overLimitQueries = new ExportQueries(
    createRepositoryStub({ listSurveysForCsv: async () => overLimitRows }),
  );
  await expect(overLimitQueries.surveysCsv({})).rejects.toMatchObject({
    code: 'EXPORT_LIMIT_EXCEEDED',
    details: { limit: 10_000 },
  });
});

test('ExportQueries.sitesGeoJson requires bbox or province, maps FeatureCollection with derived status, and enforces 2,000-Site cap', async () => {
  let capturedFilters: unknown;
  let capturedLimit: number | undefined;

  const queries = new ExportQueries(
    createRepositoryStub({
      listSitesForGeoJson: async (filters, limit) => {
        capturedFilters = filters;
        capturedLimit = limit;
        return [
          {
            code: 'SITE-01',
            name: 'Alpha Meadow',
            province_code: '81',
            area_rai: 12.5,
            version: 2,
            coverPercentages: [70, 80],
            geometry: {
              type: 'MultiPolygon',
              coordinates: [[[[98.9, 8.05], [99.0, 8.05], [99.0, 8.15], [98.9, 8.15], [98.9, 8.05]]]],
            },
          },
          {
            code: 'SITE-02',
            name: 'Empty Meadow',
            province_code: '81',
            area_rai: 5,
            version: 1,
            coverPercentages: [],
            geometry: {
              type: 'MultiPolygon',
              coordinates: [[[[98.8, 8.0], [98.85, 8.0], [98.85, 8.04], [98.8, 8.04], [98.8, 8.0]]]],
            },
          },
        ];
      },
    }),
  );

  await expect(queries.sitesGeoJson({})).rejects.toBeInstanceOf(ApplicationError);
  await expect(queries.sitesGeoJson({})).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

  const collection = await queries.sitesGeoJson({ bbox: [98.8, 8.0, 99.1, 8.2], province: '81' });
  expect(capturedFilters).toStrictEqual({ bbox: [98.8, 8.0, 99.1, 8.2], province: '81' });
  expect(capturedLimit).toBe(2_001);
  expect(collection).toStrictEqual({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[[98.9, 8.05], [99.0, 8.05], [99.0, 8.15], [98.9, 8.15], [98.9, 8.05]]]],
        },
        properties: {
          code: 'SITE-01',
          name: 'Alpha Meadow',
          province_code: '81',
          area_rai: 12.5,
          version: 2,
          siteStatus: 'very_good',
        },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[[98.8, 8.0], [98.85, 8.0], [98.85, 8.04], [98.8, 8.04], [98.8, 8.0]]]],
        },
        properties: {
          code: 'SITE-02',
          name: 'Empty Meadow',
          province_code: '81',
          area_rai: 5,
          version: 1,
          siteStatus: 'no_data',
        },
      },
    ],
  });

  const makeRow = (index: number) => ({
    code: `S-${index}`,
    name: `Site ${index}`,
    province_code: '81',
    area_rai: 1,
    version: 1,
    coverPercentages: [],
    geometry: {
      type: 'MultiPolygon' as const,
      coordinates: [[[[98.9, 8.05], [99.0, 8.05], [99.0, 8.15], [98.9, 8.15], [98.9, 8.05]]]],
    },
  });

  const atLimitQueries = new ExportQueries(
    createRepositoryStub({
      listSitesForGeoJson: async () => Array.from({ length: 2_000 }, (_, i) => makeRow(i)),
    }),
  );
  const atLimitResult = await atLimitQueries.sitesGeoJson({ province: '81' });
  expect(atLimitResult.features).toHaveLength(2_000);

  const overLimitQueries = new ExportQueries(
    createRepositoryStub({
      listSitesForGeoJson: async () => Array.from({ length: 2_001 }, (_, i) => makeRow(i)),
    }),
  );
  await expect(overLimitQueries.sitesGeoJson({ bbox: [98.8, 8.0, 99.1, 8.2] })).rejects.toMatchObject({
    code: 'EXPORT_LIMIT_EXCEEDED',
    details: { limit: 2_000 },
  });
});
