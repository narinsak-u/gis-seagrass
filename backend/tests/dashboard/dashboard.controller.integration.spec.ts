import { afterAll, beforeAll, expect, test } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { resolveDateRange } from '../../src/dashboard/application/date-range';
import { createDatabaseProvider, runMigrations } from '../../src/platform/database';

const testDatabaseUrl = process.env.IMPORT_TEST_DATABASE_URL;
const integration = testDatabaseUrl ? test : test.skip;

let app: INestApplication | undefined;
let pool: Pool | undefined;
let origin = '';

let provinceCodes: [string, string, string] = ['90', '91', '92'];
let unknownProvince = '93';
let siteCodes: string[] = [];
let speciesCodes: [string, string] = ['SP-A', 'SP-B'];
let surveyRefs: string[] = [];
let baselineActiveSites = 0;
let baselineTotalAreaRai = 0;
let baselineSurveyCount = 0;

beforeAll(async () => {
  process.env.JWT_SECRET ??= 'isolated-integration-signing-secret-32-bytes';
  if (!testDatabaseUrl) return;

  const url = new URL(testDatabaseUrl);
  process.env.PGHOST = url.hostname;
  process.env.PGPORT = url.port || '5432';
  process.env.PGUSER = decodeURIComponent(url.username);
  process.env.PGPASSWORD = decodeURIComponent(url.password);
  process.env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));

  const database = createDatabaseProvider();
  await runMigrations(database);
  pool = database.pool;

  const existingProvinces = new Set(
    (await pool.query<{ code: string }>('SELECT code FROM provinces')).rows.map((row) => row.code),
  );
  const availableDigits: string[] = [];
  for (let code = 99; code >= 10 && availableDigits.length < 4; code -= 1) {
    const candidate = String(code);
    if (!existingProvinces.has(candidate)) availableDigits.push(candidate);
  }
  if (availableDigits.length < 4) {
    throw new Error('Not enough unused 2-digit province codes available for dashboard integration test');
  }
  availableDigits.sort();
  provinceCodes = [availableDigits[0], availableDigits[1], availableDigits[2]];
  unknownProvince = availableDigits[3];

  const token = `${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  speciesCodes = [`DASH-SP1-${token}`, `DASH-SP2-${token}`];
  siteCodes = ['VG', 'GOOD', 'FAIR', 'POOR', 'NODATA', 'RETIRED', 'P2', 'PZERO-RET'].map(
    (prefix) => `DASH-${prefix}-${token}`,
  );
  surveyRefs = ['OLD', 'TIE-A', 'TIE-B', 'GOOD', 'FAIR', 'POOR', 'RET', 'P2'].map(
    (prefix) => `DASH-REF-${prefix}-${token}`,
  );

  const baselineSites = await pool.query<{ active_sites: number; total_area: number }>(
    'SELECT count(*)::int AS active_sites, COALESCE(SUM(area_rai), 0)::float8 AS total_area FROM sites WHERE deleted_at IS NULL',
  );
  const baselineSurveys = await pool.query<{ survey_count: number }>(
    `SELECT count(*)::int AS survey_count
       FROM surveys s
       JOIN sites st ON st.id = s.site_id
      WHERE st.deleted_at IS NULL
        AND s.surveyed_on >= '2025-11-01'
        AND s.surveyed_on <= '2026-03-31'`,
  );
  baselineActiveSites = baselineSites.rows[0].active_sites;
  baselineTotalAreaRai = baselineSites.rows[0].total_area;
  baselineSurveyCount = baselineSurveys.rows[0].survey_count;

  await pool.query(
    'INSERT INTO species (code, name_th, name_sci) VALUES ($1, $1, $1), ($2, $2, $2)',
    speciesCodes,
  );

  await pool.query(
    `INSERT INTO provinces (code, name_th, geom) VALUES
      ($1, 'กระบี่-test', ST_Multi(ST_GeomFromText('POLYGON((100 10,101 10,101 11,100 11,100 10))',4326))),
      ($2, 'พังงา-test', ST_Multi(ST_GeomFromText('POLYGON((101 10,102 10,102 11,101 11,101 10))',4326))),
      ($3, 'ตรัง-zero', ST_Multi(ST_GeomFromText('POLYGON((102 10,103 10,103 11,102 11,102 10))',4326)))`,
    provinceCodes,
  );

  await pool.query(
    `INSERT INTO sites (code, name, province_code, geom, area_rai, deleted_at) VALUES
      ($1, 'VG Site', $9, ST_Multi(ST_GeomFromText('POLYGON((100.1 10.1,100.2 10.1,100.2 10.2,100.1 10.2,100.1 10.1))',4326)), 10.12, NULL),
      ($2, 'Good Site', $9, ST_Multi(ST_GeomFromText('POLYGON((100.2 10.1,100.3 10.1,100.3 10.2,100.2 10.2,100.2 10.1))',4326)), 20.23, NULL),
      ($3, 'Fair Site', $9, ST_Multi(ST_GeomFromText('POLYGON((100.3 10.1,100.4 10.1,100.4 10.2,100.3 10.2,100.3 10.1))',4326)), 30.34, NULL),
      ($4, 'Poor Site', $9, ST_Multi(ST_GeomFromText('POLYGON((100.4 10.1,100.5 10.1,100.5 10.2,100.4 10.2,100.4 10.1))',4326)), 40.45, NULL),
      ($5, 'NoData Site', $9, ST_Multi(ST_GeomFromText('POLYGON((100.5 10.1,100.6 10.1,100.6 10.2,100.5 10.2,100.5 10.1))',4326)), 50.56, NULL),
      ($6, 'Retired Site', $9, ST_Multi(ST_GeomFromText('POLYGON((100.6 10.1,100.7 10.1,100.7 10.2,100.6 10.2,100.6 10.1))',4326)), 99.99, now()),
      ($7, 'P2 Site', $10, ST_Multi(ST_GeomFromText('POLYGON((101.1 10.1,101.2 10.1,101.2 10.2,101.1 10.2,101.1 10.1))',4326)), 5.50, NULL),
      ($8, 'PZero Retired', $11, ST_Multi(ST_GeomFromText('POLYGON((102.1 10.1,102.2 10.1,102.2 10.2,102.1 10.2,102.1 10.1))',4326)), 77.77, now())`,
    [...siteCodes, ...provinceCodes],
  );

  const insertedSurveys = await pool.query<{ id: string; survey_ref: string }>(
    `INSERT INTO surveys (site_id, survey_ref, geom, surveyed_on, cover_percent, created_at)
     SELECT id, $7::text, ST_SetSRID(ST_MakePoint(100.15, 10.15), 4326), DATE '2025-11-15', 10, TIMESTAMPTZ '2025-11-15T10:00:00Z' FROM sites WHERE code = $1
     UNION ALL
     SELECT id, $8::text, ST_SetSRID(ST_MakePoint(100.15, 10.15), 4326), DATE '2026-01-10', 70, TIMESTAMPTZ '2026-01-10T10:00:00Z' FROM sites WHERE code = $1
     UNION ALL
     SELECT id, $9::text, ST_SetSRID(ST_MakePoint(100.15, 10.15), 4326), DATE '2026-01-10', 80, TIMESTAMPTZ '2026-01-10T10:00:00Z' FROM sites WHERE code = $1
     UNION ALL
     SELECT id, $10::text, ST_SetSRID(ST_MakePoint(100.25, 10.15), 4326), DATE '2026-01-20', 50, TIMESTAMPTZ '2026-03-15T10:00:00Z' FROM sites WHERE code = $2
     UNION ALL
     SELECT id, $11::text, ST_SetSRID(ST_MakePoint(100.35, 10.15), 4326), DATE '2026-03-05', 25, TIMESTAMPTZ '2026-03-05T10:00:00Z' FROM sites WHERE code = $3
     UNION ALL
     SELECT id, $12::text, ST_SetSRID(ST_MakePoint(100.45, 10.15), 4326), DATE '2026-03-15', 24.99, TIMESTAMPTZ '2026-03-15T10:00:00Z' FROM sites WHERE code = $4
     UNION ALL
     SELECT id, $13::text, ST_SetSRID(ST_MakePoint(100.65, 10.15), 4326), DATE '2026-02-15', 95, TIMESTAMPTZ '2026-02-15T10:00:00Z' FROM sites WHERE code = $5
     UNION ALL
     SELECT id, $14::text, ST_SetSRID(ST_MakePoint(101.15, 10.15), 4326), DATE '2025-12-10', 60, TIMESTAMPTZ '2025-12-10T10:00:00Z' FROM sites WHERE code = $6
     RETURNING id::text, survey_ref`,
    [siteCodes[0], siteCodes[1], siteCodes[2], siteCodes[3], siteCodes[5], siteCodes[6], ...surveyRefs],
  );

  // Attach two species to each active-site survey in Jan 2026 and Dec 2025 to verify non-double-counting.
  const multiSpeciesRefs = new Set([surveyRefs[1], surveyRefs[2], surveyRefs[3], surveyRefs[7]]);
  for (const row of insertedSurveys.rows) {
    if (!multiSpeciesRefs.has(row.survey_ref)) continue;
    await pool.query(
      'INSERT INTO survey_species (survey_id, species_code) VALUES ($1, $2), ($1, $3)',
      [row.id, speciesCodes[0], speciesCodes[1]],
    );
  }

  app = await NestFactory.create(AppModule.register(database), { logger: false });
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (!address || typeof address !== 'object') throw new Error('HTTP server did not bind');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (pool) {
    if (surveyRefs.length > 0) {
      await pool.query(
        'DELETE FROM survey_species WHERE survey_id IN (SELECT id FROM surveys WHERE survey_ref = ANY($1::text[]))',
        [surveyRefs],
      );
      await pool.query('DELETE FROM surveys WHERE survey_ref = ANY($1::text[])', [surveyRefs]);
    }
    if (siteCodes.length > 0) {
      await pool.query('DELETE FROM sites WHERE code = ANY($1::text[])', [siteCodes]);
    }
    await pool.query('DELETE FROM provinces WHERE code = ANY($1::varchar[])', [provinceCodes]);
    await pool.query('DELETE FROM species WHERE code = ANY($1::text[])', [speciesCodes]);
  }
  await app?.close();
});

async function getJson(path: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${origin}${path}`);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

integration('GET /dashboard/summary aggregates active Sites and Surveys without join double-counting', async () => {
  const scoped = await getJson(`/dashboard/summary?province=${provinceCodes[0]}&from=2025-11-01&to=2026-03-31`);
  expect(scoped.status).toBe(200);
  expect(scoped.body).toStrictEqual({
    activeSites: 5,
    totalAreaRai: 151.7,
    surveyCount: 6,
    surveyPeriod: { from: '2025-11-01', to: '2026-03-31' },
  });

  const unfiltered = await getJson('/dashboard/summary?from=2025-11-01&to=2026-03-31');
  expect(unfiltered.status).toBe(200);
  expect(unfiltered.body.activeSites).toBe(baselineActiveSites + 6);
  expect(unfiltered.body.totalAreaRai).toBe(Math.round((baselineTotalAreaRai + 157.2 + Number.EPSILON) * 100) / 100);
  expect(unfiltered.body.surveyCount).toBe(baselineSurveyCount + 7);

  const defaultWindow = await getJson(`/dashboard/summary?province=${provinceCodes[0]}`);
  expect(defaultWindow.status).toBe(200);
  expect(defaultWindow.body.surveyPeriod).toStrictEqual(resolveDateRange());

  const unknown = await getJson(`/dashboard/summary?province=${unknownProvince}&from=2026-01-01&to=2026-03-31`);
  expect(unknown.status).toBe(200);
  expect(unknown.body).toStrictEqual({
    activeSites: 0,
    totalAreaRai: 0,
    surveyCount: 0,
    surveyPeriod: { from: '2026-01-01', to: '2026-03-31' },
  });
});

integration('GET /dashboard/site-status matches deriveSiteStatus across tied dates, boundaries, and no_data', async () => {
  const scoped = await getJson(`/dashboard/site-status?province=${provinceCodes[0]}`);
  expect(scoped.status).toBe(200);
  expect(scoped.body).toStrictEqual({
    statuses: [
      { status: 'very_good', count: 1 },
      { status: 'good', count: 1 },
      { status: 'fair', count: 1 },
      { status: 'poor', count: 1 },
      { status: 'no_data', count: 1 },
    ],
  });

  const unknown = await getJson(`/dashboard/site-status?province=${unknownProvince}`);
  expect(unknown.status).toBe(200);
  expect(unknown.body).toStrictEqual({
    statuses: [
      { status: 'very_good', count: 0 },
      { status: 'good', count: 0 },
      { status: 'fair', count: 0 },
      { status: 'poor', count: 0 },
      { status: 'no_data', count: 0 },
    ],
  });
});

integration('GET /dashboard/provinces includes 0-Site Provinces ordered by code ASC and reconciles totals', async () => {
  const [allProvinces, summary, statuses] = await Promise.all([
    getJson('/dashboard/provinces'),
    getJson('/dashboard/summary'),
    getJson('/dashboard/site-status'),
  ]);
  expect(allProvinces.status).toBe(200);
  const rows = allProvinces.body.provinces as Array<{ code: string; nameTh: string; activeSites: number; totalAreaRai: number }>;
  expect(rows.map((row) => row.code)).toStrictEqual([...rows.map((row) => row.code)].sort());

  const testRows = rows.filter((row) => provinceCodes.includes(row.code));
  expect(testRows).toStrictEqual([
    { code: provinceCodes[0], nameTh: 'กระบี่-test', activeSites: 5, totalAreaRai: 151.7 },
    { code: provinceCodes[1], nameTh: 'พังงา-test', activeSites: 1, totalAreaRai: 5.5 },
    { code: provinceCodes[2], nameTh: 'ตรัง-zero', activeSites: 0, totalAreaRai: 0 },
  ]);

  const totalSitesFromProvinces = rows.reduce((sum, row) => sum + row.activeSites, 0);
  const totalAreaFromProvinces = Math.round((rows.reduce((sum, row) => sum + row.totalAreaRai, 0) + Number.EPSILON) * 100) / 100;
  const totalSitesFromStatus = (statuses.body.statuses as Array<{ count: number }>).reduce((sum, item) => sum + item.count, 0);
  expect(totalSitesFromProvinces).toBe(summary.body.activeSites);
  expect(totalAreaFromProvinces).toBe(summary.body.totalAreaRai);
  expect(totalSitesFromStatus).toBe(summary.body.activeSites);

  const singleZero = await getJson(`/dashboard/provinces?province=${provinceCodes[2]}`);
  expect(singleZero.status).toBe(200);
  expect(singleZero.body).toStrictEqual({
    provinces: [{ code: provinceCodes[2], nameTh: 'ตรัง-zero', activeSites: 0, totalAreaRai: 0 }],
  });

  const unknown = await getJson(`/dashboard/provinces?province=${unknownProvince}`);
  expect(unknown.status).toBe(200);
  expect(unknown.body).toStrictEqual({ provinces: [] });
});

integration('GET /dashboard/survey-trends bins by surveyed_on, zero-fills empty months, and avoids double-counting', async () => {
  const scoped = await getJson(`/dashboard/survey-trends?province=${provinceCodes[0]}&from=2025-11-01&to=2026-03-31`);
  expect(scoped.status).toBe(200);
  expect(scoped.body).toStrictEqual({
    surveyPeriod: { from: '2025-11-01', to: '2026-03-31' },
    months: [
      { month: '2025-11', averageCoverPercent: 10, surveyCount: 1 },
      { month: '2025-12', averageCoverPercent: null, surveyCount: 0 },
      { month: '2026-01', averageCoverPercent: 66.67, surveyCount: 3 },
      { month: '2026-02', averageCoverPercent: null, surveyCount: 0 },
      { month: '2026-03', averageCoverPercent: 25, surveyCount: 2 },
    ],
  });

  const unknown = await getJson(`/dashboard/survey-trends?province=${unknownProvince}&from=2026-01-01&to=2026-02-28`);
  expect(unknown.status).toBe(200);
  expect(unknown.body).toStrictEqual({
    surveyPeriod: { from: '2026-01-01', to: '2026-02-28' },
    months: [
      { month: '2026-01', averageCoverPercent: null, surveyCount: 0 },
      { month: '2026-02', averageCoverPercent: null, surveyCount: 0 },
    ],
  });
});

integration('GET /dashboard/* rejects malformed query parameters with 400 VALIDATION_ERROR', async () => {
  const invalidPaths = [
    '/dashboard/summary?province=8',
    '/dashboard/summary?province=AB',
    '/dashboard/summary?from=2026-01-01',
    '/dashboard/summary?to=2026-01-31',
    '/dashboard/summary?from=2026-02-29&to=2026-03-01',
    '/dashboard/summary?from=2026-03-02&to=2026-03-01',
    '/dashboard/summary?from=2016-01-01&to=2026-01-31',
    '/dashboard/summary?unknown=1',
    '/dashboard/site-status?province=811',
    '/dashboard/site-status?from=2026-01-01',
    '/dashboard/provinces?province=',
    '/dashboard/survey-trends?from=2026-01-01',
  ];

  for (const path of invalidPaths) {
    const response = await getJson(path);
    expect(response.status, `expected 400 for ${path}`).toBe(400);
    expect(response.body.error).toStrictEqual({
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      details: {},
    });
  }
});
