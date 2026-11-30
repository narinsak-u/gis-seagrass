import { expect, test } from 'vitest';
import { ApplicationError } from '../../src/shared';
import { enumerateMonths, resolveDateRange } from '../../src/dashboard/application/date-range';

test('resolveDateRange defaults to last 12 Asia/Bangkok calendar months when both dates are omitted', () => {
  // 2025-12-31T18:00:00Z is 2026-01-01 01:00:00 in Asia/Bangkok (UTC+7)
  const bangkokNewYear = new Date('2025-12-31T18:00:00.000Z');
  expect(resolveDateRange(undefined, undefined, bangkokNewYear)).toStrictEqual({
    from: '2025-02-01',
    to: '2026-01-31',
  });

  // Leap-year February end in Asia/Bangkok
  const bangkokLeapFeb = new Date('2024-02-15T10:00:00.000Z');
  expect(resolveDateRange(undefined, undefined, bangkokLeapFeb)).toStrictEqual({
    from: '2023-03-01',
    to: '2024-02-29',
  });

  // November 2026
  const bangkokNov = new Date('2026-11-30T10:00:00.000Z');
  expect(resolveDateRange(undefined, undefined, bangkokNov)).toStrictEqual({
    from: '2025-12-01',
    to: '2026-11-30',
  });
});

test('resolveDateRange validates strict calendar dates, pairing, ordering, and 120-month cap', () => {
  expect(resolveDateRange('2016-02-01', '2026-01-31')).toStrictEqual({
    from: '2016-02-01',
    to: '2026-01-31',
  });
  expect(resolveDateRange('2026-05-10', '2026-05-10')).toStrictEqual({
    from: '2026-05-10',
    to: '2026-05-10',
  });

  const invalidCases: Array<[string | undefined, string | undefined]> = [
    ['2026-01-01', undefined],
    [undefined, '2026-01-31'],
    ['', '2026-01-31'],
    ['2026-01-01', ''],
    ['2026-02-29', '2026-03-01'],
    ['2026-01-01', '2026-02-30'],
    ['2026-1-1', '2026-02-01'],
    ['2026-03-02', '2026-03-01'],
    ['2016-01-01', '2026-01-31'], // 121 calendar months
    ['2016-01-31', '2026-01-01'], // still spans 121 calendar months
  ];

  for (const [from, to] of invalidCases) {
    let caught: unknown;
    try {
      resolveDateRange(from, to);
    } catch (error) {
      caught = error;
    }
    expect(caught, `expected (${from}, ${to}) to fail`).toBeInstanceOf(ApplicationError);
    expect((caught as ApplicationError).code).toBe('VALIDATION_ERROR');
  }
});

test('enumerateMonths produces a continuous YYYY-MM sequence across year boundaries', () => {
  expect(enumerateMonths('2025-11-15', '2026-02-03')).toStrictEqual([
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
  ]);
  expect(enumerateMonths('2026-07-01', '2026-07-31')).toStrictEqual(['2026-07']);
});
