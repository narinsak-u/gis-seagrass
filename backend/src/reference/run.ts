import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createDatabaseProvider, type DatabaseProvider } from '../platform/database';

interface ReferenceRecord {
  sourceRow: number;
  density: string;
  wkb: Buffer;
}

export interface ReferenceImportSummary {
  inserted: number;
  skipped_existing: number;
  rejected: number;
}

function polygonWkb(content: Buffer): Buffer {
  const ringCount = content.readUInt32LE(36);
  const pointCount = content.readUInt32LE(40);
  if (!ringCount || !pointCount || content.length !== 44 + ringCount * 4 + pointCount * 16) throw new Error('Malformed polygon record');
  const partStarts: number[] = [];
  for (let i = 0; i < ringCount; i++) partStarts.push(content.readUInt32LE(44 + i * 4));
  if (partStarts[0] !== 0 || partStarts.some((start, i) => start >= pointCount || (i > 0 && start <= partStarts[i - 1]))) throw new Error('Malformed polygon rings');
  const ringEnds = partStarts.map((_, i) => partStarts[i + 1] ?? pointCount);
  let offset = 44 + ringCount * 4;
  const wkb = Buffer.allocUnsafe(9 + ringCount * 4 + pointCount * 16);
  let cursor = 0;
  wkb.writeUInt8(1, cursor++);
  wkb.writeUInt32LE(3, cursor); cursor += 4;
  wkb.writeUInt32LE(ringCount, cursor); cursor += 4;
  let start = 0;
  for (const end of ringEnds) {
    wkb.writeUInt32LE(end - start, cursor); cursor += 4;
    for (let point = start; point < end; point++) {
      const x = content.readDoubleLE(offset);
      const y = content.readDoubleLE(offset + 8);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Non-finite coordinate');
      wkb.writeDoubleLE(x, cursor); cursor += 8;
      wkb.writeDoubleLE(y, cursor); cursor += 8;
      offset += 16;
    }
    start = end;
  }
  return wkb;
}

function dbfRows(data: Buffer): Array<string | null> {
  const count = data.readUInt32LE(4);
  const headerLength = data.readUInt16LE(8);
  const recordLength = data.readUInt16LE(10);
  const fields: Array<{ name: string; offset: number; length: number }> = [];
  let fieldOffset = 1;
  for (let cursor = 32; cursor < headerLength - 1; cursor += 32) {
    const field = data.subarray(cursor, cursor + 32);
    const name = field.subarray(0, 11).toString('ascii').replace(/\0.*$/, '');
    if (!name) break;
    const length = field[16];
    fields.push({ name, offset: fieldOffset, length });
    fieldOffset += length;
  }
  const density = fields.find((field) => field.name.toUpperCase() === 'DENSITY');
  if (!density || headerLength + count * recordLength > data.length) throw new Error('Invalid DBF or missing DENSITY field');
  return Array.from({ length: count }, (_, row) => {
    const record = data.subarray(headerLength + row * recordLength, headerLength + (row + 1) * recordLength);
    if (record[0] === 0x2a) return null;
    const value = record.subarray(density.offset, density.offset + density.length).toString('utf8').trim();
    return value || null;
  });
}

async function writeReport(path: string, rejections: Array<[number, string]>): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = resolve(dirname(path), `.reference-report-${randomUUID()}`);
  const quote = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const contents = [['row', 'reason'], ...rejections.map(([row, reason]) => [String(row), reason])].map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n';
  try {
    await writeFile(temp, contents, { encoding: 'utf8', flag: 'wx' });
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

export async function runReferenceImport(provider?: DatabaseProvider): Promise<ReferenceImportSummary> {
  const inputDir = resolve(process.env.REFERENCE_DATA_DIR ?? 'seed-data/seagrass_large_utm');
  const sourceFile = 'seagrass_large_utm';
  const [shp, shx, dbf] = await Promise.all([
    readFile(resolve(inputDir, `${sourceFile}.shp`)),
    readFile(resolve(inputDir, `${sourceFile}.shx`)),
    readFile(resolve(inputDir, `${sourceFile}.dbf`)),
  ]);
  const attributes = dbfRows(dbf);
  const expectedShapeCount = shp.readUInt32BE(24) * 2;
  const indexCount = (shx.readUInt32BE(24) * 2 - 100) / 8;
  if (expectedShapeCount !== shp.length || indexCount !== attributes.length || shp.readUInt32LE(32) !== 5) throw new Error('SHP, SHX, and DBF components do not match');
  const ownsProvider = !provider;
  const database = provider ?? createDatabaseProvider();
  const rejected: Array<[number, string]> = [];
  let inserted = 0;
  let skipped_existing = 0;
  const reportPath = resolve(process.env.REFERENCE_IMPORT_REPORT_PATH ?? '../reports/reference_import_report.csv');
  try {
    const records: ReferenceRecord[] = [];
    for (let row = 0; row < indexCount; row++) {
      try {
        const indexOffset = 100 + row * 8;
        const offset = shx.readUInt32BE(indexOffset) * 2;
        const indexedBytes = shx.readUInt32BE(indexOffset + 4) * 2;
        if (offset + 8 + indexedBytes > shp.length || shp.readUInt32BE(offset) !== row + 1 || shp.readUInt32BE(offset + 4) * 2 !== indexedBytes) {
          throw new Error('Malformed SHP record');
        }
        const content = shp.subarray(offset + 8, offset + 8 + indexedBytes);
        if (!attributes[row]) throw new Error('Missing or deleted DBF density');
        if (content.readUInt32LE(0) !== 5) throw new Error('Unsupported shape type');
        records.push({ sourceRow: row + 1, density: attributes[row]!, wkb: polygonWkb(content) });
      } catch (error) {
        rejected.push([row + 1, error instanceof Error ? error.message : String(error)]);
      }
    }
    for (let start = 0; start < records.length; start += 200) {
      const batch = records.slice(start, start + 200);
      const values: unknown[] = [];
      const tuples = batch.map(({ sourceRow, density, wkb }, index) => {
        const param = index * 3;
        values.push(sourceRow, density, wkb.toString('hex'));
        return `($${param + 1}::integer, $${param + 2}::text, ST_Transform(ST_SetSRID(ST_GeomFromWKB(decode($${param + 3}, 'hex')), 32647), 4326))`;
      });
      try {
        const result = await database.pool.query<{ source_row: number; reason: string | null }>(
          `WITH converted(source_row, density, geom) AS (VALUES ${tuples.join(',')}), valid AS (
             SELECT source_row, density, ST_Multi(geom) AS geom FROM converted WHERE ST_IsValid(geom)
           ), inserted AS (
             INSERT INTO reference_features (source_row, source_file, density, geom)
             SELECT source_row, $${values.length + 1}, density, geom FROM valid
             ON CONFLICT (source_row) DO NOTHING RETURNING source_row
           ) SELECT source_row, NULL::text AS reason FROM inserted
           UNION ALL SELECT source_row, ST_IsValidReason(geom) FROM converted WHERE NOT ST_IsValid(geom)`,
          [...values, basename(inputDir)],
        );
        const insertedCount = result.rows.filter((row) => row.reason === null).length;
        inserted += insertedCount;
        for (const row of result.rows) if (row.reason !== null) rejected.push([row.source_row, row.reason]);
        skipped_existing += batch.length - insertedCount - result.rows.filter((row) => row.reason !== null).length;
      } catch {
        for (const record of batch) {
          try {
            const result = await database.pool.query<{ inserted: boolean }>(
              `WITH converted AS (
                 SELECT ST_Transform(ST_SetSRID(ST_GeomFromWKB(decode($3, 'hex')), 32647), 4326) AS geom
               ), inserted AS (
                 INSERT INTO reference_features (source_row, source_file, density, geom)
                 SELECT $1, $4, $2, ST_Multi(geom) FROM converted WHERE ST_IsValid(geom)
                 ON CONFLICT (source_row) DO NOTHING RETURNING true AS inserted
               ) SELECT inserted FROM inserted
                 UNION ALL SELECT false FROM converted WHERE NOT ST_IsValid(geom)`,
              [record.sourceRow, record.density, record.wkb.toString('hex'), basename(inputDir)],
            );
            if (!result.rows.length) skipped_existing++;
            else if (result.rows[0].inserted) inserted++;
            else {
              const invalid = await database.pool.query<{ reason: string }>(
                `SELECT ST_IsValidReason(ST_Transform(ST_SetSRID(ST_GeomFromWKB(decode($1, 'hex')), 32647), 4326)) AS reason`,
                [record.wkb.toString('hex')],
              );
              rejected.push([record.sourceRow, invalid.rows[0].reason]);
            }
          } catch (error) {
            rejected.push([record.sourceRow, error instanceof Error ? error.message : String(error)]);
          }
        }
      }
    }
    await writeReport(reportPath, rejected);
    const summary = { inserted, skipped_existing, rejected: rejected.length };
    console.info('Reference import summary:', JSON.stringify(summary));
    return summary;
  } finally {
    if (ownsProvider) await database.close();
  }
}

if (require.main === module) {
  void runReferenceImport().catch((error: unknown) => {
    console.error('Reference import failed:', error);
    process.exitCode = 1;
  });
}
