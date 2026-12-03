import { afterAll, beforeAll, expect, test } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { createDatabaseProvider, runMigrations, type DatabaseProvider } from '../../src/platform/database';
import { AppModule } from '../../src/app.module';
import { setupSwagger } from '../../src/swagger';

const databaseUrl = process.env.IMPORT_TEST_DATABASE_URL;
const integration = databaseUrl ? test : test.skip;
let app: INestApplication | undefined;
let database: DatabaseProvider | undefined;
let sourceRows: [number, number] = [1, 2];
let origin = '';

beforeAll(async () => {
  process.env.JWT_SECRET ??= 'isolated-integration-signing-secret-32-bytes';
  if (!databaseUrl) return;
  const url = new URL(databaseUrl);
  process.env.PGHOST = url.hostname;
  process.env.PGPORT = url.port || '5432';
  process.env.PGUSER = decodeURIComponent(url.username);
  process.env.PGPASSWORD = decodeURIComponent(url.password);
  process.env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
  database = createDatabaseProvider();
  await runMigrations(database);
  const pool = database.pool;
  const firstSourceRow = Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 7), 16) + 1;
  const secondSourceRow = Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 7), 16) + 1;
  sourceRows = [-firstSourceRow, -(secondSourceRow === firstSourceRow ? secondSourceRow + 1 : secondSourceRow)];
  await pool.query(
    `INSERT INTO reference_features (source_row, source_file, density, geom) VALUES
      ($1, 'test.shp', 'dense', ST_Multi(ST_GeomFromText('POLYGON((100 10,100.05 10,100.1 10.00001,100.15 10,100.2 10,100.2 10.2,100 10.2,100 10))',4326))),
      ($2, 'test.shp', 'sparse', ST_Multi(ST_GeomFromText('POLYGON((104 10,104.2 10,104.2 10.2,104 10.2,104 10))',4326)))`,
    sourceRows,
  );
  app = await NestFactory.create(AppModule.register(database), { logger: false });
  setupSwagger(app);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  expect(address && typeof address === 'object').toBeTruthy();
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (database) await database.pool.query('DELETE FROM reference_features WHERE source_row = ANY($1::int[])', [sourceRows]);
  if (app) await app.close();
  else await database?.close();
});

async function json(query: string): Promise<{ response: Response; body: Record<string, unknown> }> {
  const response = await fetch(`${origin}/reference.geojson${query}`);
  return { response, body: await response.json() as Record<string, unknown> };
}

integration('GET /reference.geojson filters by WGS84 bbox and returns [longitude, latitude] coordinates', async () => {
  const { response, body } = await json('?bbox=99,9,101,11&zoom=14');
  expect(response.status).toBe(200);
  expect(body.type).toBe('FeatureCollection');
  const features = body.features as Array<{ id: number; properties: Record<string, unknown>; geometry: { coordinates: number[][][][] } }>;
  expect(features.map((feature) => feature.id)).toStrictEqual([sourceRows[0]]);
  expect(features[0].properties).not.toHaveProperty('sourceRow');
  expect(features[0].geometry.coordinates[0][0][0]).toStrictEqual([100, 10]);
});

integration('GET /reference.geojson returns stored geometry unchanged at zoom 14 and above', async () => {
  const { body: full } = await json('?bbox=99,9,102,11&zoom=14');
  const { body: higher } = await json('?bbox=99,9,102,11&zoom=20');
  const features = full.features as Array<{ geometry: unknown }>;
  const highFeatures = higher.features as Array<{ geometry: unknown }>;
  expect(highFeatures.map((feature) => feature.geometry)).toStrictEqual(features.map((feature) => feature.geometry));
  const stored = await database!.pool.query<{ geojson: unknown }>(
    'SELECT ST_AsGeoJSON(geom, 15)::jsonb AS geojson FROM reference_features WHERE source_row = $1', [sourceRows[0]],
  );
  expect(features[0].geometry).toStrictEqual(stored.rows[0].geojson);
});
integration('GET /reference.geojson applies deterministic metric simplification below zoom 14 without dropping features', async () => {
  const { body: first } = await json('?bbox=99,9,101,11&zoom=13');
  const { body: repeated } = await json('?bbox=99,9,101,11&zoom=13');
  const { body: lowZoom } = await json('?bbox=99,9,101,11&zoom=10');
  const { body: full } = await json('?bbox=99,9,101,11&zoom=14');
  const features = first.features as Array<{ geometry: unknown }>;
  const repeatedFeatures = repeated.features as Array<{ geometry: unknown }>;
  const lowZoomFeatures = lowZoom.features as Array<{ properties: { featureCount?: number }; geometry: { coordinates: number[][][][] } }>;
  const fullFeatures = full.features as Array<{ geometry: { coordinates: number[][][][] } }>;
  const simplified = features[0].geometry as { coordinates: number[][][][] };
  expect(features).toHaveLength(1);
  expect(repeatedFeatures.map((feature) => feature.geometry)).toStrictEqual(features.map((feature) => feature.geometry));
  expect(lowZoomFeatures).toHaveLength(1);
  expect(lowZoomFeatures[0].properties.featureCount).toBe(1);
  for (const geometry of [features[0].geometry, lowZoomFeatures[0].geometry]) {
    const valid = await database!.pool.query<{ valid: boolean }>(
      'SELECT ST_IsValid(ST_GeomFromGeoJSON($1)) AS valid',
      [JSON.stringify(geometry)],
    );
    expect(valid.rows[0].valid).toBe(true);
  }
  expect(simplified.coordinates[0][0].length).toBeLessThan(fullFeatures[0].geometry.coordinates[0][0].length);
  expect(lowZoomFeatures[0].geometry.coordinates[0][0].length).toBeLessThan(fullFeatures[0].geometry.coordinates[0][0].length);
});
integration('GET /reference.geojson preserves grouped feature counts and valid topology after low-zoom dissolve', async () => {
  const sourceRow = -Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 7), 16) - 1;
  await database!.pool.query(
    `INSERT INTO reference_features (source_row, source_file, density, geom)
     VALUES ($1, 'test.shp', 'dense',
       ST_Multi(ST_GeomFromText('POLYGON((100.01 10.01,100.02 10.01,100.02 10.02,100.01 10.02,100.01 10.01))',4326)))`,
    [sourceRow],
  );
  try {
    const { body } = await json('?bbox=99,9,101,11&zoom=10');
    const features = body.features as Array<{ properties: { featureCount?: number }; geometry: unknown }>;
    const grouped = features.find((feature) => feature.properties.featureCount === 2);
    expect(grouped).toBeDefined();
    const valid = await database!.pool.query<{ valid: boolean }>(
      'SELECT ST_IsValid(ST_GeomFromGeoJSON($1)) AS valid',
      [JSON.stringify(grouped!.geometry)],
    );
    expect(valid.rows[0].valid).toBe(true);
  } finally {
    await database!.pool.query('DELETE FROM reference_features WHERE source_row = $1', [sourceRow]);
  }
});

integration('GET /reference.geojson rejects missing or malformed bbox and zoom with shared 400 envelope', async () => {
  for (const query of ['', '?bbox=99,9,101,11', '?bbox=bad&zoom=14', '?bbox=99,9,101,11&zoom=1.5', '?bbox=99,9,101,11&zoom=25']) {
    const { response, body } = await json(query);
    expect(response.status).toBe(400);
    expect(body).toHaveProperty('error');
    expect((body.error as { code: string }).code).toMatch(/INVALID_BBOX|VALIDATION_ERROR/);
  }
});

integration('Swagger documents required bbox and supported zoom for reference GeoJSON', async () => {
  const response = await fetch(`${origin}/docs-json`);
  const document = await response.json() as { paths: Record<string, { get?: { parameters?: Array<{ name: string; required: boolean; description?: string }> } }> };
  const parameters = document.paths['/reference.geojson'].get?.parameters ?? [];
  expect(parameters.map(({ name }) => name)).toContain('bbox');
  expect(parameters.map(({ name }) => name)).toContain('zoom');
  expect(parameters.every(({ required }) => required)).toBe(true);
  expect(parameters.find(({ name }) => name === 'zoom')?.description).toContain('0–24');
});
