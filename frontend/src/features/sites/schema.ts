import { z } from "zod";
import { geometrySchema } from "../shared/geometry-schema";
import { SITE_STATUS_VALUES } from "./status";

export const siteNameSchema = z.string().trim().min(1, "Enter a Site name.");

const siteWritePropertiesSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  province_code: z.string().min(1),
  area_rai: z.number().finite(),
  version: z.number().int().finite(),
});

export const siteWriteResponseSchema = z.object({
  type: z.literal("Feature"),
  geometry: geometrySchema,
  properties: siteWritePropertiesSchema,
});

export type SiteWriteFeature = z.infer<typeof siteWriteResponseSchema>;

export const siteFeatureSchema = z.object({
  type: z.literal("Feature"),
  geometry: geometrySchema,
  properties: z.object({
    code: z.string().min(1),
    name: z.string().min(1),
    province_code: z.string().min(1),
    area_rai: z.number().finite(),
    version: z.number().int().finite(),
    siteStatus: z.enum(SITE_STATUS_VALUES),
  }),
});

export const siteFeatureCollectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(siteFeatureSchema),
});

export const siteDetailSchema = z.object({
  type: z.literal("Feature"),
  geometry: geometrySchema,
  properties: z.object({
    code: z.string().min(1),
    name: z.string().min(1),
    province_code: z.string().min(1),
    area_rai: z.number().finite(),
    version: z.number().int().finite(),
    siteStatus: z.enum(SITE_STATUS_VALUES),
    latest_survey: z.object({
      survey_ref: z.string().nullable(),
      surveyed_on: z.string().min(1),
      cover_percent: z.number().finite(),
    }).nullable(),
  }),
});
