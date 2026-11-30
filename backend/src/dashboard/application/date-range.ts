import { ApplicationError } from '../../shared';
import { isStrictCalendarDate } from '../../surveys';

export interface SurveyPeriod {
  from: string;
  to: string;
}

const MAX_DASHBOARD_MONTHS = 120;
const DEFAULT_LOOKBACK_MONTHS = 11;

const bangkokDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function parseYearMonth(date: string): { year: number; month: number } {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
  };
}

function formatMonth(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function defaultBangkokPeriod(now: Date): SurveyPeriod {
  const todayBangkok = bangkokDateFormatter.format(now);
  const { year, month } = parseYearMonth(todayBangkok);
  const startMonthIndex = year * 12 + (month - 1) - DEFAULT_LOOKBACK_MONTHS;
  const startYear = Math.floor(startMonthIndex / 12);
  const startMonth = (startMonthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${formatMonth(startYear, startMonth)}-01`,
    to: `${formatMonth(year, month)}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Validates an optional inclusive Survey date range or defaults to the last 12 Asia/Bangkok calendar months.
 */
export function resolveDateRange(from?: string, to?: string, now: Date = new Date()): SurveyPeriod {
  if (from === undefined && to === undefined) {
    return defaultBangkokPeriod(now);
  }
  if (from === undefined || to === undefined || !isStrictCalendarDate(from) || !isStrictCalendarDate(to) || from > to) {
    throw new ApplicationError('VALIDATION_ERROR', 'Validation failed');
  }

  const start = parseYearMonth(from);
  const end = parseYearMonth(to);
  const inclusiveMonths = (end.year - start.year) * 12 + (end.month - start.month) + 1;
  if (inclusiveMonths > MAX_DASHBOARD_MONTHS) {
    throw new ApplicationError('VALIDATION_ERROR', 'Validation failed');
  }

  return { from, to };
}

/**
 * Returns every YYYY-MM calendar month from `from` through `to` inclusive.
 */
export function enumerateMonths(from: string, to: string): string[] {
  const start = parseYearMonth(from);
  const end = parseYearMonth(to);
  const startIndex = start.year * 12 + (start.month - 1);
  const endIndex = end.year * 12 + (end.month - 1);
  const months: string[] = [];
  for (let index = startIndex; index <= endIndex; index += 1) {
    months.push(formatMonth(Math.floor(index / 12), (index % 12) + 1));
  }
  return months;
}
