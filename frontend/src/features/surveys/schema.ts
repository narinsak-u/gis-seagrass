import { z } from "zod";
import { SITE_STATUS_VALUES } from "@/src/features/sites/status";

export const surveyItemSchema = z.object({
  id: z.string().min(1),
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  surveyed_on: z.string().min(1),
  cover_percent: z.number().finite().min(0).max(100),
  species: z.array(z.string()),
  note: z.string().nullable(),
  created_by: z.string().nullable(),
  survey_ref: z.string().nullable().optional(),
});

export const surveyWriteResponseSchema = z.object({
  id: z.string().regex(/^[1-9][0-9]*$/),
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  surveyed_on: z.string().min(1),
  cover_percent: z.number().finite().min(0).max(100),
  species: z.array(z.string()),
  note: z.string().nullable(),
  siteStatus: z.enum(["very_good", "good", "fair", "poor", "no_data"]),
});

export type SurveyWriteResponse = z.infer<typeof surveyWriteResponseSchema>;
export const surveyPageSchema = z.object({
  items: z.array(surveyItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
});

export const surveyWriteResponseSchema = z.object({
  id: z.string().min(1),
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  surveyed_on: z.string().min(1),
  cover_percent: z.number().finite().min(0).max(100),
  species: z.array(z.string()),
  note: z.string().nullable(),
  siteStatus: z.enum(SITE_STATUS_VALUES),
});

export type SurveyWriteResponse = z.infer<typeof surveyWriteResponseSchema>;
