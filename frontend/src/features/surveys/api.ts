import { apiRequest, ApiClientError } from "@/src/lib/api";
import { DEFAULT_SURVEY_PAGE_SIZE, type SurveyPageResponse } from "./types";
import {
  surveyPageSchema,
  surveyWriteResponseSchema,
  type SurveyWriteResponse,
} from "./schema";
export type { SurveyWriteResponse } from "./schema";

export type UpdateSurveyInput = Partial<Pick<
  SurveyWriteResponse,
  "lon" | "lat" | "surveyed_on" | "cover_percent" | "species" | "note"
>>;

export interface FetchSiteSurveysParams {
  code: string;
  page?: number;
  pageSize?: number;
  token: string;
  signal?: AbortSignal;
}

export async function fetchSiteSurveys({
  code,
  page = 1,
  pageSize = DEFAULT_SURVEY_PAGE_SIZE,
  token,
  signal,
}: FetchSiteSurveysParams): Promise<SurveyPageResponse> {
  const payload = await apiRequest<unknown>(
    `/sites/${encodeURIComponent(code)}/surveys`,
    { params: { page, pageSize }, token, signal },
  );
  const result = surveyPageSchema.safeParse(payload);
  if (!result.success || result.data.page !== page) {
    throw new ApiClientError(
      0,
      "INVALID_API_RESPONSE",
      "The API returned an invalid Survey page response",
    );
  }
  return result.data;
}

export interface CreateSiteSurveyInput {
  lon: number;
  lat: number;
  surveyed_on: string;
  cover_percent: number;
  species: string[];
  note: string | null;
}

export async function createSiteSurvey({
  code,
  token,
  survey,
}: {
  code: string;
  token: string;
  survey: CreateSiteSurveyInput;
}): Promise<SurveyWriteResponse> {
  const payload = await apiRequest<unknown>(
    `/sites/${encodeURIComponent(code)}/surveys`,
    { method: "POST", data: survey, token },
  );
  const result = surveyWriteResponseSchema.safeParse(payload);
  if (!result.success) {
    throw new ApiClientError(
      0,
      "INVALID_API_RESPONSE",
      "The API returned an invalid Survey write response",
    );
  }
  return result.data;
}

export interface UpdateSurveyParams {
  id: string;
  data: UpdateSurveyInput;
  token: string;
}

export async function updateSurvey({
  id,
  data,
  token,
}: UpdateSurveyParams): Promise<SurveyWriteResponse> {
  const payload = await apiRequest<unknown>(
    `/surveys/${encodeURIComponent(id)}`,
    { method: "PATCH", data, token },
  );
  const result = surveyWriteResponseSchema.safeParse(payload);
  if (!result.success) {
    throw new ApiClientError(
      0,
      "INVALID_API_RESPONSE",
      "The API returned an invalid Survey write response",
    );
  }
  return result.data;
}

export interface DeleteSurveyParams {
  id: string;
  token: string;
  signal?: AbortSignal;
}

export async function deleteSurvey({
  id,
  token,
  signal,
}: DeleteSurveyParams): Promise<void> {
  await apiRequest<void>(`/surveys/${encodeURIComponent(id)}`, {
    method: "DELETE",
    token,
    signal,
  });
}
