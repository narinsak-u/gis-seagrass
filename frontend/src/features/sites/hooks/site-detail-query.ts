import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { dashboardQueryKeys } from "@/src/features/dashboard/hooks/dashboard-query";
import { fetchSiteDetail } from "../api";

export const siteQueryKeys = {
  detail: (code: string) => ["sites", "detail", code] as const,
};

export async function invalidateSiteQueries(client: QueryClient, code: string) {
  await Promise.all([
    client.invalidateQueries({ queryKey: siteQueryKeys.detail(code), exact: true }),
    client.invalidateQueries({ queryKey: ["sites", "viewport"] }),
    client.invalidateQueries({ queryKey: dashboardQueryKeys.all }),
  ]);
}

export function siteDetailQueryOptions(code: string) {
  return queryOptions({
    queryKey: siteQueryKeys.detail(code),
    queryFn: ({ signal }) => fetchSiteDetail({ code, signal }),
    staleTime: 30_000,
  });
}

export function fetchFreshSiteDetail(client: QueryClient, code: string) {
  return client.fetchQuery({ ...siteDetailQueryOptions(code), staleTime: 0 });
}

