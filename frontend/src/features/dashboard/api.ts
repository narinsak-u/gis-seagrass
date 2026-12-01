import type { z } from "zod";
import { apiRequest, ApiClientError } from "@/src/lib/api";
import {
  dashboardProvincesSchema,
  dashboardSiteStatusSchema,
  dashboardSummarySchema,
  dashboardSurveyTrendsSchema,
  type DashboardProvincesResponse,
  type DashboardSiteStatusResponse,
  type DashboardSummary,
  type DashboardSurveyTrendsResponse,
} from "./schema";

export interface DashboardProvinceParams {
  province?: string;
  signal?: AbortSignal;
}

export interface DashboardDateRangeParams extends DashboardProvinceParams {
  from?: string;
  to?: string;
}

function buildParams({
  province,
  from,
  to,
}: {
  province?: string;
  from?: string;
  to?: string;
}): Record<string, string> {
  const params: Record<string, string> = {};
  const trimmedProvince = province?.trim();
  const trimmedFrom = from?.trim();
  const trimmedTo = to?.trim();
  if (trimmedProvince) params.province = trimmedProvince;
  if (trimmedFrom) params.from = trimmedFrom;
  if (trimmedTo) params.to = trimmedTo;
  return params;
}

async function fetchValidatedDashboard<T>(
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
  errorMessage: string,
  signal?: AbortSignal,
): Promise<T> {
  const payload = await apiRequest<unknown>(path, { params, signal });
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiClientError(0, "INVALID_API_RESPONSE", errorMessage);
  }
  return parsed.data;
}

/** Fetches public aggregate Site counts/area and date-scoped Survey counts. */
export function fetchDashboardSummary({
  province,
  from,
  to,
  signal,
}: DashboardDateRangeParams): Promise<DashboardSummary> {
  return fetchValidatedDashboard(
    "/dashboard/summary",
    buildParams({ province, from, to }),
    dashboardSummarySchema,
    "The API returned an invalid dashboard summary response",
    signal,
  );
}

/** Fetches current Site status distribution across all five canonical statuses. */
export function fetchDashboardSiteStatus({
  province,
  signal,
}: DashboardProvinceParams): Promise<DashboardSiteStatusResponse> {
  return fetchValidatedDashboard(
    "/dashboard/site-status",
    buildParams({ province }),
    dashboardSiteStatusSchema,
    "The API returned an invalid Site status distribution response",
    signal,
  );
}

/** Fetches per-Province active Site counts and total area ordered by Province code. */
export function fetchDashboardProvinces({
  province,
  signal,
}: DashboardProvinceParams): Promise<DashboardProvincesResponse> {
  return fetchValidatedDashboard(
    "/dashboard/provinces",
    buildParams({ province }),
    dashboardProvincesSchema,
    "The API returned an invalid Province breakdown response",
    signal,
  );
}

/** Fetches continuous zero-filled monthly Survey cover trends binned by surveyed_on. */
export function fetchDashboardSurveyTrends({
  province,
  from,
  to,
  signal,
}: DashboardDateRangeParams): Promise<DashboardSurveyTrendsResponse> {
  return fetchValidatedDashboard(
    "/dashboard/survey-trends",
    buildParams({ province, from, to }),
    dashboardSurveyTrendsSchema,
    "The API returned an invalid Survey trends response",
    signal,
  );
}
