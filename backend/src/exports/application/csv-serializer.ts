export type CsvColumnKind = 'text' | 'numeric';

export interface CsvColumn<TRow> {
  header: string;
  kind: CsvColumnKind;
  value: (row: TRow) => string | number;
}

const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/;
const QUOTABLE_CSV_PATTERN = /[",\r\n]/;

function formatCsvCell(rawValue: string | number, kind: CsvColumnKind): string {
  let text = String(rawValue);
  if (kind === 'text' && FORMULA_PREFIX_PATTERN.test(text)) {
    text = `'${text}`;
  }
  return QUOTABLE_CSV_PATTERN.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Serializes rows to UTF-8 BOM CSV with CRLF line endings, RFC 4180 quoting,
 * and spreadsheet formula-injection neutralization on text columns only.
 */
export function serializeCsv<TRow>(columns: readonly CsvColumn<TRow>[], rows: readonly TRow[]): string {
  const headerLine = columns.map((column) => formatCsvCell(column.header, 'text')).join(',');
  const dataLines = rows.map((row) =>
    columns.map((column) => formatCsvCell(column.value(row), column.kind)).join(','),
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}\r\n`;
}
