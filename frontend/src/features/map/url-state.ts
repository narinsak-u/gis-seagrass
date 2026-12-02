import type { SiteFilterCriteria } from "@/src/features/sites/filtering";
import { isSiteStatus } from "@/src/features/sites/status";

export interface WorkspaceUrlState {
  site: string | null;
  filters: SiteFilterCriteria;
}

const SITE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,31}$/;
const PROVINCE_CODE_PATTERN = /^\d{2}$/;
const SEARCH_MAX_LENGTH = 100;

function singleParameter(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : null;
}

export function parseWorkspaceUrl(url: string | URL): WorkspaceUrlState {
  const params = new URL(url, "http://localhost").searchParams;
  const site = singleParameter(params, "site");
  const province = singleParameter(params, "province");
  const status = singleParameter(params, "status");
  const search = singleParameter(params, "q");

  return {
    site: site && SITE_CODE_PATTERN.test(site) ? site : null,
    filters: {
      province: province && PROVINCE_CODE_PATTERN.test(province) ? province : "",
      siteStatus: status && isSiteStatus(status) ? status : "",
      search: search && search.length <= SEARCH_MAX_LENGTH ? search : "",
    },
  };
}

export function serializeWorkspaceUrl(url: string | URL, state: WorkspaceUrlState): string {
  const target = new URL(url, "http://localhost");
  const params = new URLSearchParams();
  if (state.site && SITE_CODE_PATTERN.test(state.site)) params.set("site", state.site);
  if (PROVINCE_CODE_PATTERN.test(state.filters.province)) params.set("province", state.filters.province);
  if (state.filters.siteStatus && isSiteStatus(state.filters.siteStatus)) {
    params.set("status", state.filters.siteStatus);
  }
  if (state.filters.search && state.filters.search.length <= SEARCH_MAX_LENGTH) {
    params.set("q", state.filters.search);
  }
  target.search = params.toString();
  return `${target.pathname}${target.search}${target.hash}`;
}

