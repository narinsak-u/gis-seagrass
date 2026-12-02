import { apiRequest } from "@/src/lib/api";
import type { SurveyPointFeatureCollection } from "./types";
import { isAuthorizedSurveyRole } from "./types";

export async function fetchSurveyViewport({
  bbox,
  token,
  signal,
}: {
  bbox: string;
  token: string;
  signal?: AbortSignal;
}): Promise<SurveyPointFeatureCollection> {
  const params = new URLSearchParams({ bbox });
  return apiRequest<SurveyPointFeatureCollection>(`/surveys.geojson?${params}`, {
    token,
    signal,
  });
}

export function shouldFetchSurveyViewport({
  enabled,
  role,
  selectedSiteCode,
  zoom,
}: {
  enabled: boolean;
  role: unknown;
  selectedSiteCode: string | null;
  zoom: number;
}): boolean {
  return enabled && isAuthorizedSurveyRole(role) && !selectedSiteCode && zoom >= 12;
}
