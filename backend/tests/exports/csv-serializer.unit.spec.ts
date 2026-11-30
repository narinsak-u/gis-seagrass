import { expect, test } from 'vitest';
import { parse } from 'csv-parse/sync';
import { serializeCsv, type CsvColumn } from '../../src/exports/application/csv-serializer';

interface SampleRow {
  code: string;
  count: number;
}

const columns: readonly CsvColumn<SampleRow>[] = [
  { header: 'code', kind: 'text', value: (row) => row.code },
  { header: 'count', kind: 'numeric', value: (row) => row.count },
];

test('serializeCsv emits UTF-8 BOM, CRLF line endings, header, and rows', () => {
  const emptyCsv = serializeCsv(columns, []);
  expect(emptyCsv).toBe('\uFEFFcode,count\r\n');

  const csv = serializeCsv(columns, [
    { code: 'SITE-01', count: 42 },
    { code: 'SITE-02', count: 0 },
  ]);
  expect(csv).toBe('\uFEFFcode,count\r\nSITE-01,42\r\nSITE-02,0\r\n');
});

test('serializeCsv applies RFC 4180 quoting for delimiters, double quotes, newlines, and UTF-8 Thai text', () => {
  const csv = serializeCsv(columns, [
    { code: 'อ่าว "พังงา", 1\nline2\rline3', count: 12.5 },
  ]);

  expect(csv).toBe('\uFEFFcode,count\r\n"อ่าว ""พังงา"", 1\nline2\rline3",12.5\r\n');

  const parsed = parse(csv, { bom: true, columns: true }) as Array<{ code: string; count: string }>;
  expect(parsed).toStrictEqual([{ code: 'อ่าว "พังงา", 1\nline2\rline3', count: '12.5' }]);
});

test('serializeCsv neutralizes leading formula prefixes on text columns only and leaves numeric columns unprefixed', () => {
  const csv = serializeCsv(columns, [
    { code: '=SUM(A1)', count: -98.5 },
    { code: '+cmd', count: -1 },
    { code: '-cmd', count: 0 },
    { code: '@cmd', count: 10 },
    { code: '\tcmd', count: 20 },
    { code: '\rcmd', count: 30 },
    { code: 'safe-code=1+2', count: -45.123 },
  ]);

  expect(csv).toBe(
    '\uFEFFcode,count\r\n'
    + "'=SUM(A1),-98.5\r\n"
    + "'+cmd,-1\r\n"
    + "'-cmd,0\r\n"
    + "'@cmd,10\r\n"
    + "'\tcmd,20\r\n"
    + "\"'\rcmd\",30\r\n"
    + 'safe-code=1+2,-45.123\r\n',
  );
});
