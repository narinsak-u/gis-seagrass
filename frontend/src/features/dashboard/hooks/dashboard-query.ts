import { queryOptions } from "@tanstack/react-query";
import {
  fetchDashboardProvinces,
  fetchDashboardSiteStatus,
  fetchDashboardSummary,
  fetchDashboardSurveyTrends,
} from "../api";

export const dashboardQueryKeys = {
  all: ["dashboard"] as const,
  summary: (filters: { province?: string; from?: string; to?: string }) =>
    [
      "dashboard",
      "summary",
      filters.province?.trim() || "all",
      filters.from?.trim() || "default",
      filters.to?.trim() || "default",
    ] as const,
  siteStatus: (province?: string) =>
    ["dashboard", "site-status", province?.trim() || "all"] as const,
  provinces: (province?: string) =>
    ["dashboard", "provinces", province?.trim() || "all"] as const,
  surveyTrends: (filters: { province?: string; from?: string; to?: string }) =>
    [
      "dashboard",
      "survey-trends",
      filters.province?.trim() || "all",
      filters.from?.trim() || "default",
      filters.to?.trim() || "default",
    ] as const,
};

export function dashboardSummaryQueryOptions({
  province,
  from,
  to,
  enabled = true,
}: {
  province?: string;
  from?: string;
  to?: string;
  enabled?: boolean;
}) {
  return queryOptions({
    queryKey: dashboardQueryKeys.summary({ province, from, to }),
    queryFn: ({ signal }) => fetchDashboardSummary({ province, from, to, signal }),
    staleTime: 30_000,
    enabled,
  });
}

export function dashboardSiteStatusQueryOptions({
  province,
  enabled = true,
}: {
  province?: string;
  enabled?: boolean;
}) {
  return queryOptions({
    queryKey: dashboardQueryKeys.siteStatus(province),
    queryFn: ({ signal }) => fetchDashboardSiteStatus({ province, signal }),
    staleTime: 30_000,
    enabled,
  });
}

export function dashboardProvincesQueryOptions({
  province,
  enabled = true,
}: {
  province?: string;
  enabled?: boolean;
} = {}) {
  return queryOptions({
    queryKey: dashboardQueryKeys.provinces(province),
    queryFn: ({ signal }) => fetchDashboardProvinces({ province, signal }),
    staleTime: 30_000,
    enabled,
  });
}

export function dashboardSurveyTrendsQueryOptions({
  province,
  from,
  to,
  enabled = true,
}: {
  province?: string;
  from?: string;
  to?: string;
  enabled?: boolean;
}) {
  return queryOptions({
    queryKey: dashboardQueryKeys.surveyTrends({ province, from, to }),
    queryFn: ({ signal }) => fetchDashboardSurveyTrends({ province, from, to, signal }),
    staleTime: 30_000,
    enabled,
  });
}
