import { afterAll, beforeAll, expect, test } from 'vitest';
import { BadRequestException, Module, ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AuthGuard, type ActorRole, type AuthenticatedActor } from '../../src/auth/auth.module';
import { AuthService } from '../../src/auth/application/auth.service';
import { ExportQueries } from '../../src/exports/application/export-queries';
import type {
  ExportReadRepository,
  SiteCsvExportRow,
  SiteGeoJsonExportFilters,
  SiteGeoJsonExportRow,
  SurveyCsvExportRow,
} from '../../src/exports/application/export-read.repository';
import { ExportsController } from '../../src/exports/presentation/exports.controller';
import { ApiErrorFilter } from '../../src/platform/errors/error.filter';

let siteRowsOverride: SiteCsvExportRow[] | null = null;
let surveyRowsOverride: SurveyCsvExportRow[] | null = null;
let siteGeoJsonRowsOverride: SiteGeoJsonExportRow[] | null = null;
let lastGeoJsonFilters: SiteGeoJsonExportFilters | null = null;

const stubRepository: ExportReadRepository = {
  listSitesForCsv: async (province) => {
    if (siteRowsOverride) return siteRowsOverride;
    if (province === '99') return [];
    return [
      {
        code: 'S-01',
        name: 'อ่าว "กระบี่"',
        province_code: '81',
        area_rai: 12.34,
        version: 1,
        coverPercentages: [80],
      },
    ];
  },
  listSurveysForCsv: async () => {
    if (surveyRowsOverride) return surveyRowsOverride;
    return [
      {
        site_code: 'S-01',
        survey_id: '101',
        surveyed_on: '2026-03-01',
        cover_percent: 80,
        lon: 98.9,
        lat: 8.05,
        species: ['TH', 'CS'],
      },
    ];
  },
  listSitesForGeoJson: async (filters) => {
    lastGeoJsonFilters = filters;
    if (siteGeoJsonRowsOverride) return siteGeoJsonRowsOverride;
    if (filters.province === '99') return [];
    return [
      {
        code: 'S-01',
        name: 'อ่าว "กระบี่"',
        province_code: '81',
        area_rai: 12.34,
        version: 1,
        coverPercentages: [80],
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[[98.9, 8.05], [99.0, 8.05], [99.0, 8.15], [98.9, 8.15], [98.9, 8.05]]]],
        },
      },
    ];
  },
};

const tokenActors = new Map<string, AuthenticatedActor>([
  ['viewer-token', { id: '00000000-0000-0000-0000-000000000001', email: 'viewer@example.test', role: 'viewer' }],
  ['editor-token', { id: '00000000-0000-0000-0000-000000000002', email: 'editor@example.test', role: 'editor' }],
  ['admin-token', { id: '00000000-0000-0000-0000-000000000003', email: 'admin@example.test', role: 'admin' }],
  ['other-role-token', { id: '00000000-0000-0000-0000-000000000004', email: 'guest@example.test', role: 'guest' as ActorRole }],
]);

class TestExportsModule {}
Module({
  controllers: [ExportsController],
  providers: [
    { provide: APP_FILTER, useClass: ApiErrorFilter },
    {
      provide: APP_PIPE,
      useFactory: () => new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: false },
        exceptionFactory: () => new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: {},
        }),
      }),
    },
    AuthGuard,
    {
      provide: AuthService,
      useValue: {
        resolveAccessToken: async (token: string) => tokenActors.get(token) ?? null,
      },
    },
    { provide: ExportQueries, useFactory: () => new ExportQueries(stubRepository) },
  ],
})(TestExportsModule);

let app: INestApplication;
let origin = '';

beforeAll(async () => {
  app = await NestFactory.create(TestExportsModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (!address || typeof address !== 'object') throw new Error('Failed to bind test server');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app.close();
});

test('GET /exports/sites.csv returns public UTF-8 BOM CSV with safe headers', async () => {
  siteRowsOverride = null;
  const response = await fetch(`${origin}/exports/sites.csv?province=81`);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
  expect(response.headers.get('content-disposition')).toBe('attachment; filename="sites-81.csv"');

  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(Array.from(bytes.slice(0, 3))).toStrictEqual([0xef, 0xbb, 0xbf]);
  const text = Buffer.from(bytes).toString('utf8');
  expect(text).toBe(
    '\uFEFFcode,name,province_code,area_rai,version,siteStatus\r\n'
    + 'S-01,"อ่าว ""กระบี่""",81,12.34,1,very_good\r\n',
  );
});

test('GET /exports/surveys.csv enforces AuthGuard/Roles and returns CSV for viewer, editor, and admin', async () => {
  surveyRowsOverride = null;

  const anon = await fetch(`${origin}/exports/surveys.csv`);
  expect(anon.status).toBe(401);
  expect(anon.headers.get('content-disposition')).toBeNull();
  expect(await anon.json()).toStrictEqual({
    error: { code: 'UNAUTHORIZED', message: 'Authentication required', details: {} },
  });

  const forbidden = await fetch(`${origin}/exports/surveys.csv`, {
    headers: { authorization: 'Bearer other-role-token' },
  });
  expect(forbidden.status).toBe(403);
  expect(forbidden.headers.get('content-disposition')).toBeNull();
  expect(await forbidden.json()).toStrictEqual({
    error: { code: 'FORBIDDEN', message: 'Insufficient permissions', details: {} },
  });

  for (const token of ['viewer-token', 'editor-token', 'admin-token']) {
    const ok = await fetch(`${origin}/exports/surveys.csv`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(ok.headers.get('content-disposition')).toBe('attachment; filename="surveys.csv"');
    const bytes = new Uint8Array(await ok.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toStrictEqual([0xef, 0xbb, 0xbf]);
    const text = Buffer.from(bytes).toString('utf8');
    expect(text).toBe(
      '\uFEFFsite_code,survey_id,surveyed_on,cover_percent,lon,lat,species\r\n'
      + 'S-01,101,2026-03-01,80,98.9,8.05,CS|TH\r\n',
    );
  }
});

test('GET /exports/*.csv returns 400 VALIDATION_ERROR for invalid queries and 413 EXPORT_LIMIT_EXCEEDED before setting attachment headers', async () => {
  const invalidPaths = [
    '/exports/sites.csv?province=8',
    '/exports/sites.csv?province=AB',
    '/exports/sites.csv?province=',
    '/exports/sites.csv?unknown=1',
    '/exports/surveys.csv?province=8',
    '/exports/surveys.csv?from=2026-01-01',
    '/exports/surveys.csv?to=2026-01-31',
    '/exports/surveys.csv?from=2026-02-29&to=2026-03-01',
    '/exports/surveys.csv?from=2026-03-02&to=2026-03-01',
    '/exports/surveys.csv?unknown=1',
  ];
  for (const path of invalidPaths) {
    const res = await fetch(`${origin}${path}`, {
      headers: { authorization: 'Bearer viewer-token' },
    });
    expect(res.status, `expected 400 for ${path}`).toBe(400);
    expect(res.headers.get('content-disposition')).toBeNull();
    expect(await res.json()).toStrictEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: {} },
    });
  }

  siteRowsOverride = Array.from({ length: 10_001 }, (_, i) => ({
    code: `S-${i}`,
    name: `Site ${i}`,
    province_code: '81',
    area_rai: 1,
    version: 1,
    coverPercentages: [],
  }));
  const sitesOverflow = await fetch(`${origin}/exports/sites.csv`);
  expect(sitesOverflow.status).toBe(413);
  expect(sitesOverflow.headers.get('content-type')).toContain('application/json');
  expect(sitesOverflow.headers.get('content-disposition')).toBeNull();
  expect(await sitesOverflow.json()).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 10_000 } },
  });
  siteRowsOverride = null;

  surveyRowsOverride = Array.from({ length: 10_001 }, (_, i) => ({
    site_code: 'S-01',
    survey_id: String(i + 1),
    surveyed_on: '2026-01-01',
    cover_percent: 50,
    lon: 100,
    lat: 10,
    species: [],
  }));
  const surveysOverflow = await fetch(`${origin}/exports/surveys.csv`, {
    headers: { authorization: 'Bearer viewer-token' },
  });
  expect(surveysOverflow.status).toBe(413);
  expect(surveysOverflow.headers.get('content-type')).toContain('application/json');
  expect(surveysOverflow.headers.get('content-disposition')).toBeNull();
  expect(await surveysOverflow.json()).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 10_000 } },
  });
  surveyRowsOverride = null;
});

test('Swagger document exposes CSV export operations, parameters, auth, and error responses', () => {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Test')
      .setVersion('1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
      .build(),
  );
  const paths = document.paths as Record<string, {
    get?: {
      parameters?: Array<{ name: string }>;
      security?: Array<Record<string, string[]>>;
      responses?: Record<string, unknown>;
    };
  }>;

  expect(Object.keys(paths).sort()).toStrictEqual([
    '/exports/sites.csv',
    '/exports/sites.geojson',
    '/exports/surveys.csv',
  ]);
  expect(new Set(paths['/exports/sites.csv']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province']));
  expect(paths['/exports/sites.csv']?.get?.security).toBeUndefined();
  expect(new Set(paths['/exports/sites.geojson']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['bbox', 'province']));
  expect(paths['/exports/sites.geojson']?.get?.security).toBeUndefined();
  expect(new Set(paths['/exports/surveys.csv']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province', 'from', 'to']));
  expect(paths['/exports/surveys.csv']?.get?.security).toStrictEqual([{ 'access-token': [] }]);

  for (const status of ['200', '400', '413', '500']) {
    expect(paths['/exports/sites.csv']?.get?.responses?.[status]).toBeTruthy();
    expect(paths['/exports/sites.geojson']?.get?.responses?.[status]).toBeTruthy();
    expect(paths['/exports/surveys.csv']?.get?.responses?.[status]).toBeTruthy();
  }
  expect(paths['/exports/surveys.csv']?.get?.responses?.['401']).toBeTruthy();
  expect(paths['/exports/surveys.csv']?.get?.responses?.['403']).toBeTruthy();
  expect(document.components?.schemas?.ApiErrorEnvelope).toBeTruthy();
});

test('GET /exports/sites.geojson returns public FeatureCollection with application/geo+json and safe attachment filename', async () => {
  siteGeoJsonRowsOverride = null;
  lastGeoJsonFilters = null;

  const byProvince = await fetch(`${origin}/exports/sites.geojson?province=81`);
  expect(byProvince.status).toBe(200);
  expect(byProvince.headers.get('content-type')).toBe('application/geo+json; charset=utf-8');
  expect(byProvince.headers.get('content-disposition')).toBe('attachment; filename="sites-81.geojson"');
  expect(lastGeoJsonFilters).toStrictEqual({ bbox: undefined, province: '81' });
  expect(await byProvince.json()).toStrictEqual({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[[98.9, 8.05], [99.0, 8.05], [99.0, 8.15], [98.9, 8.15], [98.9, 8.05]]]],
        },
        properties: {
          code: 'S-01',
          name: 'อ่าว "กระบี่"',
          province_code: '81',
          area_rai: 12.34,
          version: 1,
          siteStatus: 'very_good',
        },
      },
    ],
  });

  const byBbox = await fetch(`${origin}/exports/sites.geojson?bbox=98.8,8.0,99.1,8.2`);
  expect(byBbox.status).toBe(200);
  expect(byBbox.headers.get('content-type')).toBe('application/geo+json; charset=utf-8');
  expect(byBbox.headers.get('content-disposition')).toBe('attachment; filename="sites.geojson"');
  expect(lastGeoJsonFilters).toStrictEqual({ bbox: [98.8, 8.0, 99.1, 8.2], province: undefined });

  const combined = await fetch(`${origin}/exports/sites.geojson?bbox=98.8,8.0,99.1,8.2&province=81`);
  expect(combined.status).toBe(200);
  expect(combined.headers.get('content-disposition')).toBe('attachment; filename="sites-81.geojson"');
  expect(lastGeoJsonFilters).toStrictEqual({ bbox: [98.8, 8.0, 99.1, 8.2], province: '81' });
});

test('GET /exports/sites.geojson rejects unscoped, invalid bbox/province, and >2,000 Features before setting attachment headers', async () => {
  siteGeoJsonRowsOverride = null;

  for (const path of [
    '/exports/sites.geojson',
    '/exports/sites.geojson?province=8',
    '/exports/sites.geojson?province=AB',
    '/exports/sites.geojson?province=',
    '/exports/sites.geojson?province=81&unknown=1',
  ]) {
    const res = await fetch(`${origin}${path}`);
    expect(res.status, `expected 400 VALIDATION_ERROR for ${path}`).toBe(400);
    expect(res.headers.get('content-disposition')).toBeNull();
    expect(await res.json()).toStrictEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: {} },
    });
  }

  for (const path of [
    '/exports/sites.geojson?bbox=',
    '/exports/sites.geojson?bbox=&province=81',
    '/exports/sites.geojson?bbox=100,10,102',
    '/exports/sites.geojson?bbox=100,10,NaN,11',
    '/exports/sites.geojson?bbox=-181,10,102,11',
    '/exports/sites.geojson?bbox=100,10,100,11',
    '/exports/sites.geojson?bbox=101,10,100,11&province=81',
  ]) {
    const res = await fetch(`${origin}${path}`);
    expect(res.status, `expected 400 INVALID_BBOX for ${path}`).toBe(400);
    expect(res.headers.get('content-disposition')).toBeNull();
    expect(await res.json()).toMatchObject({
      error: { code: 'INVALID_BBOX' },
    });
  }

  siteGeoJsonRowsOverride = Array.from({ length: 2_001 }, (_, i) => ({
    code: `S-${i}`,
    name: `Site ${i}`,
    province_code: '81',
    area_rai: 1,
    version: 1,
    coverPercentages: [],
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[98.9, 8.05], [99.0, 8.05], [99.0, 8.15], [98.9, 8.15], [98.9, 8.05]]]],
    },
  }));
  const overflow = await fetch(`${origin}/exports/sites.geojson?province=81`);
  expect(overflow.status).toBe(413);
  expect(overflow.headers.get('content-type')).toContain('application/json');
  expect(overflow.headers.get('content-disposition')).toBeNull();
  expect(await overflow.json()).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 2_000 } },
  });
  siteGeoJsonRowsOverride = null;
});
