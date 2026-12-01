export interface DashboardFilters {
  province: string;
  from: string;
  to: string;
}

export interface ValidatedDashboardFilters {
  filters: DashboardFilters;
  provinceValid: boolean;
  dateRangeValid: boolean;
  provinceError: string | null;
  dateError: string | null;
}

export const EMPTY_DASHBOARD_FILTERS: DashboardFilters = {
  province: "",
  from: "",
  to: "",
};

const MAX_DASHBOARD_MONTHS = 120;
const PROVINCE_CODE_PATTERN = /^\d{2}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Checks whether a string is a real YYYY-MM-DD calendar date. */
export function isStrictCalendarDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Validates Province code and paired Survey date-range filters for the dashboard. */
export function validateDashboardFilters(input: DashboardFilters): ValidatedDashboardFilters {
  const filters: DashboardFilters = {
    province: input.province.trim(),
    from: input.from.trim(),
    to: input.to.trim(),
  };

  let provinceError: string | null = null;
  if (filters.province.length > 0 && !PROVINCE_CODE_PATTERN.test(filters.province)) {
    provinceError = "Province filter must be a 2-digit code.";
  }

  let dateError: string | null = null;
  const hasFrom = filters.from.length > 0;
  const hasTo = filters.to.length > 0;

  if (hasFrom !== hasTo) {
    dateError = "Provide both From and To dates to filter by survey period.";
  } else if (hasFrom && hasTo) {
    if (!isStrictCalendarDate(filters.from) || !isStrictCalendarDate(filters.to)) {
      dateError = "Enter valid calendar dates in YYYY-MM-DD format.";
    } else if (filters.from > filters.to) {
      dateError = "Start date (From) must be on or before end date (To).";
    } else {
      const startYear = Number(filters.from.slice(0, 4));
      const startMonth = Number(filters.from.slice(5, 7));
      const endYear = Number(filters.to.slice(0, 4));
      const endMonth = Number(filters.to.slice(5, 7));
      const inclusiveMonths = (endYear - startYear) * 12 + (endMonth - startMonth) + 1;
      if (inclusiveMonths > MAX_DASHBOARD_MONTHS) {
        dateError = "Survey date range cannot exceed 120 calendar months.";
      }
    }
  }

  return {
    filters,
    provinceValid: provinceError === null,
    dateRangeValid: dateError === null,
    provinceError,
    dateError,
  };
}

/** Parses and validates dashboard filter values from URL search parameters. */
export function parseDashboardFilters(searchParams: Pick<URLSearchParams, "get">): ValidatedDashboardFilters {
  return validateDashboardFilters({
    province: searchParams.get("province") ?? "",
    from: searchParams.get("from") ?? "",
    to: searchParams.get("to") ?? "",
  });
}

/** Serializes non-empty dashboard filters into URLSearchParams. */
export function buildDashboardSearchParams(filters: DashboardFilters): URLSearchParams {
  const params = new URLSearchParams();
  const province = filters.province.trim();
  const from = filters.from.trim();
  const to = filters.to.trim();
  if (province) params.set("province", province);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  return params;
}
