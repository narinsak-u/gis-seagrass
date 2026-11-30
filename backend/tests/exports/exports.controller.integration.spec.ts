import { afterAll, beforeAll, expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { parse } from 'csv-parse/sync';
import type { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { signAccessToken } from '../../src/auth/application/auth-token';
import { createDatabaseProvider, runMigrations } from '../../src/platform/database';
import { setupSwagger } from '../../src/swagger';

const testDatabaseUrl = process.env.IMPORT_TEST_DATABASE_URL;
const integration = testDatabaseUrl ? test : test.skip;

let app: INestApplication | undefined;
let pool: Pool | undefined;
let origin = '';

let provinceCodes: [string, string, string] = ['90', '91', '92'];
let unknownProvince = '93';
let siteCodes: string[] = [];
let speciesCodes: [string, string] = ['EXP-SP-B', 'EXP-SP-A'];
let surveyRefs: string[] = [];
let userIds: Record<'viewer' | 'editor' | 'admin' | 'inactive', string> = {
  viewer: '',
  editor: '',
  admin: '',
  inactive: '',
};
let tokenPrefix = '';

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
    throw new Error('Not enough unused 2-digit province codes available for exports integration test');
  }
  availableDigits.sort();
  provinceCodes = [availableDigits[0], availableDigits[1], availableDigits[2]];
  unknownProvince = availableDigits[3];

  tokenPrefix = `${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  // Choose codes so speciesCodes[1] sorts before speciesCodes[0] lexicographically
  speciesCodes = [`EXP-SP-B-${tokenPrefix}`, `EXP-SP-A-${tokenPrefix}`];
  siteCodes = [
    `EXP-A-${tokenPrefix}`,
    `=EXP-B-${tokenPrefix}`,
    `EXP-NODATA-${tokenPrefix}`,
    `EXP-RET-${tokenPrefix}`,
    `EXP-P2-${tokenPrefix}`,
  ];
  surveyRefs = ['TIE-1', 'TIE-2', 'OLD', 'NO-SP', 'RET', 'P2'].map((tag) => `EXP-REF-${tag}-${tokenPrefix}`);

  userIds = {
    viewer: randomUUID(),
    editor: randomUUID(),
    admin: randomUUID(),
    inactive: randomUUID(),
  };

  await pool.query(
    `INSERT INTO users (id, email, password_hash, role, is_active) VALUES
      ($1, $2, 'unused', 'viewer', true),
      ($3, $4, 'unused', 'editor', true),
      ($5, $6, 'unused', 'admin', true),
      ($7, $8, 'unused', 'viewer', false)`,
    [
      userIds.viewer, `${randomUUID()}@example.test`,
      userIds.editor, `${randomUUID()}@example.test`,
      userIds.admin, `${randomUUID()}@example.test`,
      userIds.inactive, `${randomUUID()}@example.test`,
    ],
  );

  await pool.query(
    'INSERT INTO species (code, name_th, name_sci) VALUES ($1, $1, $1), ($2, $2, $2)',
    speciesCodes,
  );

  await pool.query(
    `INSERT INTO provinces (code, name_th, geom) VALUES
      ($1, 'export-p1', ST_Multi(ST_GeomFromText('POLYGON((100 10,101 10,101 11,100 11,100 10))',4326))),
      ($2, 'export-p2', ST_Multi(ST_GeomFromText('POLYGON((101 10,102 10,102 11,101 11,101 10))',4326))),
      ($3, 'export-cap', ST_Multi(ST_GeomFromText('POLYGON((102 10,103 10,103 11,102 11,102 10))',4326)))`,
    provinceCodes,
  );

  await pool.query(
    `INSERT INTO sites (code, name, province_code, geom, area_rai, version, created_by, updated_by, deleted_at) VALUES
      ($1, 'อ่าว "กระบี่", 1', $6, ST_Multi(ST_GeomFromText('POLYGON((100.1 10.1,100.2 10.1,100.2 10.2,100.1 10.2,100.1 10.1))',4326)), 10.25, 2, $8, $8, NULL),
      ($2, '+Formula Name', $6, ST_Multi(ST_GeomFromText('POLYGON((100.2 10.1,100.3 10.1,100.3 10.2,100.2 10.2,100.2 10.1))',4326)), 20.50, 1, $8, $8, NULL),
      ($3, 'NoData Site', $6, ST_Multi(ST_GeomFromText('POLYGON((100.3 10.1,100.4 10.1,100.4 10.2,100.3 10.2,100.3 10.1))',4326)), 30.00, 1, $8, $8, NULL),
      ($4, 'Retired Site', $6, ST_Multi(ST_GeomFromText('POLYGON((100.4 10.1,100.5 10.1,100.5 10.2,100.4 10.2,100.4 10.1))',4326)), 99.99, 1, $8, $8, now()),
      ($5, 'P2 Site', $7, ST_Multi(ST_GeomFromText('POLYGON((101.1 10.1,101.2 10.1,101.2 10.2,101.1 10.2,101.1 10.1))',4326)), 5.50, 1, $8, $8, NULL)`,
    [...siteCodes, provinceCodes[0], provinceCodes[1], userIds.admin],
  );

  const insertedSurveys = await pool.query<{ id: string; survey_ref: string }>(
    `INSERT INTO surveys (site_id, survey_ref, geom, surveyed_on, cover_percent, note, photo_key, created_by, updated_by)
     SELECT id, $5::text, ST_SetSRID(ST_MakePoint(100.15, 10.15), 4326), DATE '2026-02-10', 70, 'SECRET_NOTE_1', 'secret-photo-1.jpg', $11::uuid, $11::uuid FROM sites WHERE code = $1
     UNION ALL
     SELECT id, $6::text, ST_SetSRID(ST_MakePoint(100.16, 10.16), 4326), DATE '2026-02-10', 80, 'SECRET_NOTE_2', 'secret-photo-2.jpg', $11::uuid, $11::uuid FROM sites WHERE code = $1
     UNION ALL
     SELECT id, $7::text, ST_SetSRID(ST_MakePoint(100.14, 10.14), 4326), DATE '2020-01-15', 10, 'SECRET_NOTE_3', 'secret-photo-3.jpg', $11::uuid, $11::uuid FROM sites WHERE code = $1
     UNION ALL
     SELECT id, $8::text, ST_SetSRID(ST_MakePoint(100.25, 10.15), 4326), DATE '2026-01-20', 40, 'SECRET_NOTE_4', 'secret-photo-4.jpg', $11::uuid, $11::uuid FROM sites WHERE code = $2
     UNION ALL
     SELECT id, $9::text, ST_SetSRID(ST_MakePoint(100.45, 10.15), 4326), DATE '2026-03-01', 90, 'RETIRED_NOTE', 'retired.jpg', $11::uuid, $11::uuid FROM sites WHERE code = $3
     UNION ALL
     SELECT id, $10::text, ST_SetSRID(ST_MakePoint(101.15, 10.15), 4326), DATE '2026-03-05', 60, 'P2_NOTE', 'p2.jpg', $11::uuid, $11::uuid FROM sites WHERE code = $4
     RETURNING id::text, survey_ref`,
    [siteCodes[0], siteCodes[1], siteCodes[3], siteCodes[4], ...surveyRefs, userIds.admin],
  );

  // Attach both species (inserted in reverse alphabetical order) to TIE-1 and TIE-2
  for (const row of insertedSurveys.rows) {
    if (row.survey_ref === surveyRefs[0] || row.survey_ref === surveyRefs[1]) {
      await pool.query(
        'INSERT INTO survey_species (survey_id, species_code) VALUES ($1, $2), ($1, $3)',
        [row.id, speciesCodes[0], speciesCodes[1]],
      );
    }
  }

  app = await NestFactory.create(AppModule.register(database), { logger: false });
  setupSwagger(app);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (!address || typeof address !== 'object') throw new Error('HTTP server did not bind');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (pool) {
    await pool.query(
      'DELETE FROM survey_species WHERE survey_id IN (SELECT id FROM surveys WHERE site_id IN (SELECT id FROM sites WHERE province_code = ANY($1::varchar[])))',
      [provinceCodes],
    );
    await pool.query(
      'DELETE FROM surveys WHERE site_id IN (SELECT id FROM sites WHERE province_code = ANY($1::varchar[]))',
      [provinceCodes],
    );
    await pool.query('DELETE FROM sites WHERE province_code = ANY($1::varchar[])', [provinceCodes]);
    await pool.query('DELETE FROM provinces WHERE code = ANY($1::varchar[])', [provinceCodes]);
    await pool.query('DELETE FROM species WHERE code = ANY($1::text[])', [speciesCodes]);
    await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [Object.values(userIds)]);
  }
  await app?.close();
});

async function fetchRaw(path: string, token?: string): Promise<{ status: number; headers: Headers; bytes: Uint8Array; text: string }> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${origin}${path}`, { headers });
  const bytes = new Uint8Array(await response.arrayBuffer());
  return {
    status: response.status,
    headers: response.headers,
    bytes,
    text: Buffer.from(bytes).toString('utf8'),
  };
}

integration('GET /exports/sites.csv returns public active Sites ordered code ASC without private/audit or soft-deleted records', async () => {
  const res = await fetchRaw(`/exports/sites.csv?province=${provinceCodes[0]}`);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
  expect(res.headers.get('content-disposition')).toBe(`attachment; filename="sites-${provinceCodes[0]}.csv"`);
  expect(Array.from(res.bytes.slice(0, 3))).toStrictEqual([0xef, 0xbb, 0xbf]);
  expect(res.text.includes('\r\n')).toBe(true);
  expect(res.text).not.toContain(siteCodes[3]); // retired site excluded
  expect(res.text).not.toContain(userIds.admin);

  const records = parse(res.text, { bom: true, columns: true }) as Array<Record<string, string>>;
  expect(Object.keys(records[0] ?? {})).toStrictEqual([
    'code',
    'name',
    'province_code',
    'area_rai',
    'version',
    'siteStatus',
  ]);
  const expectedOrder = (await pool!.query<{ code: string }>(
    'SELECT code FROM sites WHERE province_code = $1 AND deleted_at IS NULL ORDER BY code ASC',
    [provinceCodes[0]],
  )).rows.map((r) => r.code);
  expect(records.map((r) => r.code.replace(/^'/, ''))).toStrictEqual(expectedOrder);
  const byCode = new Map(records.map((r) => [r.code, r]));

  expect(byCode.get(siteCodes[0])).toStrictEqual({
    code: siteCodes[0],
    name: 'อ่าว "กระบี่", 1',
    province_code: provinceCodes[0],
    area_rai: '10.25',
    version: '2',
    siteStatus: 'very_good', // latest date tied avg(70, 80) = 75
  });
  expect(byCode.get(`'${siteCodes[1]}`)).toStrictEqual({
    code: `'${siteCodes[1]}`,
    name: "'+Formula Name",
    province_code: provinceCodes[0],
    area_rai: '20.5',
    version: '1',
    siteStatus: 'fair',
  });
  expect(byCode.get(siteCodes[2])).toStrictEqual({
    code: siteCodes[2],
    name: 'NoData Site',
    province_code: provinceCodes[0],
    area_rai: '30',
    version: '1',
    siteStatus: 'no_data',
  });

  const emptyProvince = await fetchRaw(`/exports/sites.csv?province=${unknownProvince}`);
  expect(emptyProvince.status).toBe(200);
  expect(emptyProvince.text).toBe('\uFEFFcode,name,province_code,area_rai,version,siteStatus\r\n');
});

integration('GET /exports/surveys.csv enforces RBAC, filters active-Site Surveys, joins sorted species, and excludes private columns', async () => {
  const anon = await fetchRaw(`/exports/surveys.csv?province=${provinceCodes[0]}`);
  expect(anon.status).toBe(401);
  expect(anon.headers.get('content-disposition')).toBeNull();

  const inactive = await fetchRaw(`/exports/surveys.csv?province=${provinceCodes[0]}`, signAccessToken(userIds.inactive));
  expect(inactive.status).toBe(401);

  for (const role of ['viewer', 'editor', 'admin'] as const) {
    const res = await fetchRaw(`/exports/surveys.csv?province=${provinceCodes[0]}`, signAccessToken(userIds[role]));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="surveys-${provinceCodes[0]}.csv"`);
    expect(Array.from(res.bytes.slice(0, 3))).toStrictEqual([0xef, 0xbb, 0xbf]);
    expect(res.text).not.toContain('SECRET_NOTE');
    expect(res.text).not.toContain('RETIRED_NOTE');
    expect(res.text).not.toContain('secret-photo');
    expect(res.text).not.toContain(userIds.admin);
    expect(res.text).not.toContain(siteCodes[3]); // retired site survey excluded

    const records = parse(res.text, { bom: true, columns: true }) as Array<Record<string, string>>;
    expect(Object.keys(records[0] ?? {})).toStrictEqual([
      'site_code',
      'survey_id',
      'surveyed_on',
      'cover_percent',
      'lon',
      'lat',
      'species',
    ]);
    // All history (including 2020-01-15) ordered surveyed_on DESC, id DESC
    expect(records.map((r) => r.surveyed_on)).toStrictEqual([
      '2026-02-10',
      '2026-02-10',
      '2026-01-20',
      '2020-01-15',
    ]);
    expect(BigInt(records[0].survey_id) > BigInt(records[1].survey_id)).toBe(true);
    expect(records[0].species).toBe(`${speciesCodes[1]}|${speciesCodes[0]}`);
    expect(records[1].species).toBe(`${speciesCodes[1]}|${speciesCodes[0]}`);
    expect(records[2].site_code).toBe(`'${siteCodes[1]}`);
    expect(records[2].species).toBe('');
    expect(records[3].species).toBe('');
  }

  const ranged = await fetchRaw(
    `/exports/surveys.csv?province=${provinceCodes[0]}&from=2026-01-01&to=2026-02-28`,
    signAccessToken(userIds.viewer),
  );
  expect(ranged.status).toBe(200);
  const rangedRecords = parse(ranged.text, { bom: true, columns: true }) as Array<Record<string, string>>;
  expect(rangedRecords).toHaveLength(3);
  expect(rangedRecords.map((r) => r.surveyed_on)).toStrictEqual(['2026-02-10', '2026-02-10', '2026-01-20']);
});

integration('GET /exports/*.csv returns 400 VALIDATION_ERROR on bad params and 413 EXPORT_LIMIT_EXCEEDED when >10,000 rows match', async () => {
  const badHalf = await fetchRaw(`/exports/surveys.csv?province=${provinceCodes[0]}&from=2026-01-01`, signAccessToken(userIds.viewer));
  expect(badHalf.status).toBe(400);
  expect(badHalf.headers.get('content-disposition')).toBeNull();
  expect(JSON.parse(badHalf.text)).toStrictEqual({
    error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: {} },
  });

  const badOrder = await fetchRaw(`/exports/surveys.csv?from=2026-03-02&to=2026-03-01`, signAccessToken(userIds.viewer));
  expect(badOrder.status).toBe(400);

  // Seed 10,001 Sites and 10,001 Surveys in provinceCodes[2] to verify LIMIT 10001 pre-serialization check
  await pool!.query(
    `INSERT INTO sites (code, name, province_code, geom, area_rai)
     SELECT $1 || '-' || g::text, 'Cap Site ' || g::text, $2,
            ST_Multi(ST_GeomFromText('POLYGON((102.1 10.1,102.2 10.1,102.2 10.2,102.1 10.2,102.1 10.1))',4326)),
            1.0
       FROM generate_series(1, 10001) AS g`,
    [`CAP-${tokenPrefix}`, provinceCodes[2]],
  );

  const sitesOverflow = await fetchRaw(`/exports/sites.csv?province=${provinceCodes[2]}`);
  expect(sitesOverflow.status).toBe(413);
  expect(sitesOverflow.headers.get('content-disposition')).toBeNull();
  expect(sitesOverflow.headers.get('content-type')).toContain('application/json');
  expect(JSON.parse(sitesOverflow.text)).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 10_000 } },
  });

  await pool!.query(
    `INSERT INTO surveys (site_id, geom, surveyed_on, cover_percent)
     SELECT s.id, ST_SetSRID(ST_MakePoint(102.15, 10.15), 4326), DATE '2026-01-01', 50
       FROM sites s
      WHERE s.province_code = $1`,
    [provinceCodes[2]],
  );

  const surveysOverflow = await fetchRaw(`/exports/surveys.csv?province=${provinceCodes[2]}`, signAccessToken(userIds.viewer));
  expect(surveysOverflow.status).toBe(413);
  expect(surveysOverflow.headers.get('content-disposition')).toBeNull();
  expect(surveysOverflow.headers.get('content-type')).toContain('application/json');
  expect(JSON.parse(surveysOverflow.text)).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 10_000 } },
  });

  const geoJsonProvinceOverflow = await fetchRaw(`/exports/sites.geojson?province=${provinceCodes[2]}`);
  expect(geoJsonProvinceOverflow.status).toBe(413);
  expect(geoJsonProvinceOverflow.headers.get('content-disposition')).toBeNull();
  expect(geoJsonProvinceOverflow.headers.get('content-type')).toContain('application/json');
  expect(JSON.parse(geoJsonProvinceOverflow.text)).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 2_000 } },
  });

  const geoJsonBboxOverflow = await fetchRaw('/exports/sites.geojson?bbox=102.15,10.15,102.16,10.16');
  expect(geoJsonBboxOverflow.status).toBe(413);
  expect(geoJsonBboxOverflow.headers.get('content-disposition')).toBeNull();
  expect(JSON.parse(geoJsonBboxOverflow.text)).toStrictEqual({
    error: { code: 'EXPORT_LIMIT_EXCEEDED', message: 'Export limit exceeded', details: { limit: 2_000 } },
  });
});

integration('GET /exports/sites.geojson filters by province, bbox, and combined scope, preserves [lon, lat], and rejects invalid params', async () => {
  const unscoped = await fetchRaw('/exports/sites.geojson');
  expect(unscoped.status).toBe(400);
  expect(unscoped.headers.get('content-disposition')).toBeNull();
  expect(JSON.parse(unscoped.text)).toStrictEqual({
    error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: {} },
  });

  for (const query of ['?bbox=bad', `?bbox=100,10,100,11&province=${provinceCodes[0]}`, '?bbox=']) {
    const badBbox = await fetchRaw(`/exports/sites.geojson${query}`);
    expect(badBbox.status, query).toBe(400);
    expect(badBbox.headers.get('content-disposition')).toBeNull();
    expect((JSON.parse(badBbox.text) as { error: { code: string } }).error.code, query).toBe('INVALID_BBOX');
  }

  const byProvince = await fetchRaw(`/exports/sites.geojson?province=${provinceCodes[0]}`);
  expect(byProvince.status).toBe(200);
  expect(byProvince.headers.get('content-type')).toBe('application/geo+json; charset=utf-8');
  expect(byProvince.headers.get('content-disposition')).toBe(`attachment; filename="sites-${provinceCodes[0]}.geojson"`);
  expect(byProvince.text).not.toContain(siteCodes[3]);
  expect(byProvince.text).not.toContain(userIds.admin);

  const provinceCollection = JSON.parse(byProvince.text) as {
    type: string;
    features: Array<{
      type: string;
      geometry: { type: string; coordinates: number[][][][] };
      properties: Record<string, unknown>;
    }>;
  };
  expect(provinceCollection.type).toBe('FeatureCollection');

  const expectedOrder = (
    await pool!.query<{ code: string }>(
      'SELECT code FROM sites WHERE province_code = $1 AND deleted_at IS NULL ORDER BY code ASC',
      [provinceCodes[0]],
    )
  ).rows.map((row) => row.code);
  expect(provinceCollection.features.map((f) => f.properties.code)).toStrictEqual(expectedOrder);

  const firstFeature = provinceCollection.features.find((f) => f.properties.code === siteCodes[0]);
  expect(firstFeature).toStrictEqual({
    type: 'Feature',
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[100.1, 10.1], [100.2, 10.1], [100.2, 10.2], [100.1, 10.2], [100.1, 10.1]]]],
    },
    properties: {
      code: siteCodes[0],
      name: 'อ่าว "กระบี่", 1',
      province_code: provinceCodes[0],
      area_rai: 10.25,
      version: 2,
      siteStatus: 'very_good',
    },
  });

  // BBOX-only: boundary contact at 100.2 with siteCodes[0] and overlap with siteCodes[1], excluding siteCodes[2] (>=100.3)
  const byBbox = await fetchRaw('/exports/sites.geojson?bbox=100.2,10.1,100.25,10.2');
  expect(byBbox.status).toBe(200);
  expect(byBbox.headers.get('content-type')).toBe('application/geo+json; charset=utf-8');
  expect(byBbox.headers.get('content-disposition')).toBe('attachment; filename="sites.geojson"');
  const bboxCollection = JSON.parse(byBbox.text) as typeof provinceCollection;
  expect(new Set(bboxCollection.features.map((f) => f.properties.code))).toStrictEqual(new Set([siteCodes[0], siteCodes[1]]));

  // Combined bbox + province filters out provinceCodes[0] sites inside bbox
  const combined = await fetchRaw(`/exports/sites.geojson?bbox=100,10,102,11&province=${provinceCodes[1]}`);
  expect(combined.status).toBe(200);
  expect(combined.headers.get('content-disposition')).toBe(`attachment; filename="sites-${provinceCodes[1]}.geojson"`);
  const combinedCollection = JSON.parse(combined.text) as typeof provinceCollection;
  expect(combinedCollection.features.map((f) => f.properties.code)).toStrictEqual([siteCodes[4]]);

  // Soft-deleted site inside bbox is excluded
  const retiredBbox = await fetchRaw('/exports/sites.geojson?bbox=100.41,10.11,100.49,10.19');
  expect(retiredBbox.status).toBe(200);
  expect((JSON.parse(retiredBbox.text) as typeof provinceCollection).features).toStrictEqual([]);

  // Valid unknown 2-digit province returns empty FeatureCollection
  const emptyProvince = await fetchRaw(`/exports/sites.geojson?province=${unknownProvince}`);
  expect(emptyProvince.status).toBe(200);
  expect(JSON.parse(emptyProvince.text)).toStrictEqual({ type: 'FeatureCollection', features: [] });
});

integration('Swagger OpenAPI document exposes CSV and GeoJSON export paths and error envelopes', async () => {
  const res = await fetchRaw('/docs-json');
  expect(res.status).toBe(200);
  const document = JSON.parse(res.text) as {
    paths: Record<string, {
      get?: {
        parameters?: Array<{ name: string }>;
        security?: Array<Record<string, string[]>>;
        responses?: Record<string, { content?: Record<string, { schema?: { $ref?: string } }> }>;
      };
    }>;
  };

  const sitesOp = document.paths['/exports/sites.csv']?.get;
  const surveysOp = document.paths['/exports/surveys.csv']?.get;
  const geoJsonOp = document.paths['/exports/sites.geojson']?.get;
  expect(sitesOp && surveysOp && geoJsonOp).toBeTruthy();
  expect(new Set(sitesOp?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province']));
  expect(sitesOp?.security).toBeUndefined();
  expect(new Set(geoJsonOp?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['bbox', 'province']));
  expect(geoJsonOp?.security).toBeUndefined();
  expect(geoJsonOp?.responses?.['200']?.content?.['application/geo+json']).toBeTruthy();
  expect(new Set(surveysOp?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province', 'from', 'to']));
  expect(surveysOp?.security).toStrictEqual([{ 'access-token': [] }]);

  for (const status of ['400', '413', '500']) {
    expect(sitesOp?.responses?.[status]?.content?.['application/json']?.schema?.$ref).toBe('#/components/schemas/ApiErrorEnvelope');
    expect(geoJsonOp?.responses?.[status]?.content?.['application/json']?.schema?.$ref).toBe('#/components/schemas/ApiErrorEnvelope');
    expect(surveysOp?.responses?.[status]?.content?.['application/json']?.schema?.$ref).toBe('#/components/schemas/ApiErrorEnvelope');
  }
  expect(surveysOp?.responses?.['401']?.content?.['application/json']?.schema?.$ref).toBe('#/components/schemas/ApiErrorEnvelope');
  expect(surveysOp?.responses?.['403']?.content?.['application/json']?.schema?.$ref).toBe('#/components/schemas/ApiErrorEnvelope');
});
