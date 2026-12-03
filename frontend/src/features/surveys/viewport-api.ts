import { z } from "zod";
import { apiRequest, ApiClientError } from "@/src/lib/api";
import type { SurveyPointFeatureCollection } from "./types";
import { isAuthorizedSurveyRole } from "./types";

const surveyViewportSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({
    type: z.literal("Feature"),
    id: z.string().min(1),
    geometry: z.object({
      type: z.literal("Point"),
      coordinates: z.tuple([
        z.number().finite().min(-180).max(180),
        z.number().finite().min(-90).max(90),
      ]),
    }),
    properties: z.object({
      id: z.string().min(1),
    }),
  })),
});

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
  const payload = await apiRequest<unknown>(`/surveys.geojson?${params}`, {
    token,
    signal,
  });
  const result = surveyViewportSchema.safeParse(payload);
  if (!result.success) {
    throw new ApiClientError(0, "INVALID_API_RESPONSE", "The API returned an invalid Survey viewport response");
  }
  return result.data;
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

export function resolveVisibleSurveyPoints({
  authorized,
  selectedSiteCode,
  selectedSitePoints,
  viewportEligible,
  viewportPoints,
  viewportIsError,
}: {
  authorized: boolean;
  selectedSiteCode: string | null;
  selectedSitePoints: SurveyPointFeatureCollection | null;
  viewportEligible: boolean;
  viewportPoints: SurveyPointFeatureCollection | null | undefined;
  viewportIsError: boolean;
}): SurveyPointFeatureCollection | null {
  if (!authorized) return null;
  if (selectedSiteCode) {
    return selectedSitePoints?.features.every(
      (feature) => feature.properties.siteCode === selectedSiteCode,
    )
      ? selectedSitePoints
      : null;
  }
  if (!viewportEligible || viewportIsError) return null;
  return viewportPoints ?? null;
}
