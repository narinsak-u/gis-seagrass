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
      site_code: z.string().min(1),
      surveyed_on: z.string().min(1),
      cover_percent: z.number().finite().min(0).max(100).optional(),
      species: z.string().optional(),
      note: z.string().nullable().optional(),
      created_by: z.string().nullable().optional(),
      survey_ref: z.string().nullable().optional(),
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
