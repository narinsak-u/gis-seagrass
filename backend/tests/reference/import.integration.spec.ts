import { afterAll, beforeAll, expect, test } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { runMigrations } from '../../src/platform/database';
import { runReferenceImport } from '../../src/reference/run';

const databaseUrl = process.env.IMPORT_TEST_DATABASE_URL;
const integration = databaseUrl ? test : test.skip;
let pool: Pool | undefined;

beforeAll(async () => {
  if (!databaseUrl) return;
  const url = new URL(databaseUrl);
  process.env.PGHOST = url.hostname;
  process.env.PGPORT = url.port || '5432';
  process.env.PGUSER = decodeURIComponent(url.username);
  process.env.PGPASSWORD = decodeURIComponent(url.password);
  process.env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
  await runMigrations();
  pool = new Pool({ connectionString: databaseUrl });
  await pool.query('TRUNCATE reference_features');
});

afterAll(async () => {
  await pool?.query('TRUNCATE reference_features');
  await pool?.end();
});

integration('imports supplied UTM polygons with stable provenance and WGS84 geometry, repeatedly', async () => {
  const reportPath = `/tmp/reference-import-${Date.now()}.csv`;
  process.env.REFERENCE_DATA_DIR = `${process.cwd()}/seed-data/seagrass_large_utm`;
  process.env.REFERENCE_IMPORT_REPORT_PATH = reportPath;
  try {
    const first = await runReferenceImport();
    expect(first).toStrictEqual({ inserted: 20000, skipped_existing: 0, rejected: 0 });
    const feature = await pool!.query<{ source_row: number; density: string; srid: number; projected_srid: number; longitude: number; latitude: number; first_longitude: number; first_latitude: number; first_easting: number; first_northing: number }>(
      `SELECT source_row, density, ST_SRID(geom) AS srid, ST_SRID(geom_utm) AS projected_srid,
              ST_X(ST_PointOnSurface(geom)) AS longitude, ST_Y(ST_PointOnSurface(geom)) AS latitude,
              ST_X(ST_PointN(ST_ExteriorRing(ST_GeometryN(geom, 1)), 1)) AS first_longitude,
              ST_Y(ST_PointN(ST_ExteriorRing(ST_GeometryN(geom, 1)), 1)) AS first_latitude,
              ST_X(ST_PointN(ST_ExteriorRing(ST_GeometryN(geom_utm, 1)), 1)) AS first_easting,
              ST_Y(ST_PointN(ST_ExteriorRing(ST_GeometryN(geom_utm, 1)), 1)) AS first_northing
         FROM reference_features WHERE source_row = 1`,
    );
    expect(feature.rows).toHaveLength(1);
    expect(feature.rows[0].density).toBeTruthy();
    expect(feature.rows[0].srid).toBe(4326);
    expect(feature.rows[0].projected_srid).toBe(32647);
    expect(feature.rows[0].longitude).toBeGreaterThan(90);
    expect(feature.rows[0].longitude).toBeLessThan(110);
    expect(feature.rows[0].latitude).toBeGreaterThan(0);
    expect(feature.rows[0].latitude).toBeLessThan(30);
    expect(feature.rows[0].first_longitude).toBeCloseTo(99.69486074, 6);
    expect(feature.rows[0].first_latitude).toBeCloseTo(7.15519904, 6);
    expect(feature.rows[0].first_easting).toBeCloseTo(576724.28, 2);
    expect(feature.rows[0].first_northing).toBeCloseTo(790963.59, 2);
    const index = await pool!.query(
      "SELECT indexname FROM pg_indexes WHERE tablename = 'reference_features' AND indexdef ILIKE '%USING gist%'",
    );
    expect(index.rows.length).toBeGreaterThan(0);
    const second = await runReferenceImport();
    expect(second).toStrictEqual({ inserted: 0, skipped_existing: 20000, rejected: 0 });
    const count = await pool!.query<{ count: string }>('SELECT count(*)::text FROM reference_features');
    expect(count.rows[0].count).toBe('20000');
  } finally {
    delete process.env.REFERENCE_DATA_DIR;
    delete process.env.REFERENCE_IMPORT_REPORT_PATH;
  }
});

integration('reports a malformed source polygon with its source row', async () => {
  const sourceDir = `${process.cwd()}/seed-data/seagrass_large_utm`;
  await pool!.query('TRUNCATE reference_features');
  const directory = await mkdtemp(join(tmpdir(), 'reference-import-'));
  const reportPath = join(directory, 'report.csv');
  try {
    for (const extension of ['shx', 'dbf']) {
      await writeFile(join(directory, `seagrass_large_utm.${extension}`), await readFile(join(sourceDir, `seagrass_large_utm.${extension}`)));
    }
    const shp = await readFile(join(sourceDir, 'seagrass_large_utm.shp'));
    shp.writeUInt32LE(0, 108);
    await writeFile(join(directory, 'seagrass_large_utm.shp'), shp);
    process.env.REFERENCE_DATA_DIR = directory;
    process.env.REFERENCE_IMPORT_REPORT_PATH = reportPath;
    expect(await runReferenceImport()).toStrictEqual({ inserted: 19999, skipped_existing: 0, rejected: 1 });
    expect(await readFile(reportPath, 'utf8')).toContain('1,Unsupported shape type');
  } finally {
    delete process.env.REFERENCE_DATA_DIR;
    delete process.env.REFERENCE_IMPORT_REPORT_PATH;
    await rm(directory, { recursive: true, force: true });
  }
});
integration('bisects database transform failures and keeps valid neighboring rows importable', async () => {
  const sourceDir = `${process.cwd()}/seed-data/seagrass_large_utm`;
  const directory = await mkdtemp(join(tmpdir(), 'reference-import-batch-'));
  const reportPath = join(directory, 'report.csv');
  await pool!.query('TRUNCATE reference_features');
  try {
    const shp = await readFile(join(sourceDir, 'seagrass_large_utm.shp'));
    const shx = await readFile(join(sourceDir, 'seagrass_large_utm.shx'));
    const dbf = await readFile(join(sourceDir, 'seagrass_large_utm.dbf'));
    const recordOffsets = [0, 1, 2].map((index) => ({
      offset: shx.readUInt32BE(100 + index * 8) * 2,
      length: shx.readUInt32BE(104 + index * 8) * 2,
    }));
    const shpEnd = recordOffsets[2].offset + 8 + recordOffsets[2].length;
    const fixtureShp = Buffer.from(shp.subarray(0, shpEnd));
    const badShapeOffset = recordOffsets[1].offset + 8;
    const ringCount = fixtureShp.readUInt32LE(badShapeOffset + 36);
    const pointCount = fixtureShp.readUInt32LE(badShapeOffset + 40);
    const coordinatesOffset = badShapeOffset + 44 + ringCount * 4;
    for (let point = 0; point < pointCount; point++) {
      fixtureShp.writeDoubleLE(1e300, coordinatesOffset + point * 16);
    }
    fixtureShp.writeUInt32BE(fixtureShp.length / 2, 24);
    const fixtureShx = Buffer.from(shx.subarray(0, 100 + recordOffsets.length * 8));
    fixtureShx.writeUInt32BE(fixtureShx.length / 2, 24);
    const headerLength = dbf.readUInt16LE(8);
    const recordLength = dbf.readUInt16LE(10);
    const fixtureDbf = Buffer.from(dbf.subarray(0, headerLength + recordLength * recordOffsets.length));
    fixtureDbf.writeUInt32LE(recordOffsets.length, 4);
    await Promise.all([
      writeFile(join(directory, 'seagrass_large_utm.shp'), fixtureShp),
      writeFile(join(directory, 'seagrass_large_utm.shx'), fixtureShx),
      writeFile(join(directory, 'seagrass_large_utm.dbf'), fixtureDbf),
    ]);
    process.env.REFERENCE_DATA_DIR = directory;
    process.env.REFERENCE_IMPORT_REPORT_PATH = reportPath;
    expect(await runReferenceImport()).toStrictEqual({ inserted: 2, skipped_existing: 0, rejected: 1 });
    expect(await readFile(reportPath, 'utf8')).toMatch(/^2,.+$/m);
    const neighbors = await pool!.query<{ source_row: number }>(
      'SELECT source_row FROM reference_features ORDER BY source_row',
    );
    expect(neighbors.rows.map((row) => row.source_row)).toStrictEqual([1, 3]);
    expect(await runReferenceImport()).toStrictEqual({ inserted: 0, skipped_existing: 2, rejected: 1 });
    expect((await pool!.query('SELECT source_row FROM reference_features ORDER BY source_row')).rows).toStrictEqual(neighbors.rows);
  } finally {
    delete process.env.REFERENCE_DATA_DIR;
    delete process.env.REFERENCE_IMPORT_REPORT_PATH;
    await pool!.query('TRUNCATE reference_features');
    await rm(directory, { recursive: true, force: true });
  }
});
