import { cpus, freemem, platform, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { createDatabaseProvider } from '../platform/database';

// Full Province 82 (Phang Nga) bounding box from backend/seed-data/provinces.geojson
const bbox = [97.9, 8.45, 98.95, 9.1] as const;
const zoom = 10;
const warmRequests = 10;

async function main(): Promise<void> {
  const database = createDatabaseProvider();
  let app;
  try {
    const { rows: databaseInfo } = await database.pool.query<{ version: string; shared_buffers: string; database: string }>(
      `SELECT version(), current_setting('shared_buffers') AS shared_buffers, current_database() AS database`,
    );
    app = await NestFactory.create(AppModule.register(database), { logger: false });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('Could not determine API address');
    const url = `http://127.0.0.1:${address.port}/reference.geojson?bbox=${bbox.join(',')}&zoom=${zoom}`;
    const request = async () => {
      const started = performance.now();
      const response = await fetch(url);
      const body = await response.arrayBuffer();
      const elapsedMs = performance.now() - started;
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${new TextDecoder().decode(body)}`);
      const result = JSON.parse(new TextDecoder().decode(body)) as {
        features?: Array<{ properties?: { featureCount?: number } }>;
      };
      if (!result.features?.length) throw new Error('Benchmark bbox returned no reference features');
      const sourceFeatureCount = result.features.reduce(
        (sum, feature) => sum + (feature.properties?.featureCount ?? 1),
        0,
      );
      return { elapsedMs, bytes: body.byteLength, featureCount: result.features.length, sourceFeatureCount };
    };
    const cold = await request();
    const warm: Array<{ elapsedMs: number; bytes: number; featureCount: number; sourceFeatureCount: number }> = [];
    for (let i = 0; i < warmRequests; i++) warm.push(await request());
    const sorted = warm.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
    const percentile = (p: number) => sorted[Math.ceil(p * sorted.length) - 1];
    const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
    const variance = sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length;
    const { rows: [{ row_count: rowCount }] } = await database.pool.query<{ row_count: string }>(
      'SELECT count(*)::text AS row_count FROM reference_features',
    );
    const midLat = (bbox[1] + bbox[3]) / 2;
    const toleranceMeters = (156543.03392804097 * Math.cos((midLat * Math.PI) / 180)) / (2 ** zoom);
    const plan = await database.pool.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
       SELECT source_file, density,
         floor(ST_XMin(geom) * 20)::int AS gx,
         floor(ST_YMin(geom) * 20)::int AS gy,
         count(*)::int AS feature_count,
         ST_AsGeoJSON(ST_Multi(ST_Transform(ST_Union(ST_SimplifyPreserveTopology(geom_utm, $5)), 4326)), 5) AS geometry
       FROM reference_features
       WHERE ST_Intersects(geom, ST_MakeEnvelope($1, $2, $3, $4, 4326))
       GROUP BY source_file, density, floor(ST_XMin(geom) * 20)::int, floor(ST_YMin(geom) * 20)::int
       ORDER BY source_file, density, gx, gy`,
      [...bbox, toleranceMeters],
    );
    const stats = await database.pool.query<{ heap_blks_hit: string; heap_blks_read: string; idx_blks_hit: string; idx_blks_read: string }>(
      `SELECT heap_blks_hit, heap_blks_read, idx_blks_hit, idx_blks_read
       FROM pg_statio_user_tables WHERE relname = 'reference_features'`,
    );

    console.log(JSON.stringify({
      request: url,
      datasetRows: Number(rowCount),
      sourceFeaturesRepresented: cold.sourceFeatureCount,
      featuresReturned: cold.featureCount,
      payloadBytes: cold.bytes,
      coldMs: Number(cold.elapsedMs.toFixed(3)),
      warm: {
        count: warm.length,
        p50Ms: Number(percentile(0.5).toFixed(3)),
        p95Ms: Number(percentile(0.95).toFixed(3)),
        maxMs: Number(Math.max(...sorted).toFixed(3)),
        varianceMs2: Number(variance.toFixed(3)),
        payloadBytes: warm[0].bytes,
      },
      environment: {
        node: process.version,
        platform: `${platform()} ${process.arch}`,
        cpu: cpus()[0]?.model,
        cpuCount: cpus().length,
        totalMemoryBytes: totalmem(),
        freeMemoryBytes: freemem(),
        database: databaseInfo[0],
        cache: {
          firstRequestAfterBenchmarkProcessStart: true,
          cacheState: 'Benchmark does not clear caches; use a fresh database clone or PostgreSQL restart for a shared-buffer-cold first request. OS cache remains uncontrolled.',
          referenceTableBlocks: stats.rows[0],
        },
      },
      explainAnalyzeBuffers: plan.rows.map(({ 'QUERY PLAN': line }) => line),
    }, null, 2));
  } finally {
    await app?.close();
    await database.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
