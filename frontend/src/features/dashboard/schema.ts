import { z } from "zod";
import { SITE_STATUS_VALUES } from "@/src/features/sites/status";

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const surveyPeriodSchema = z.object({
  from: isoDateSchema,
  to: isoDateSchema,
});

export type SurveyPeriod = z.infer<typeof surveyPeriodSchema>;

export const dashboardSummarySchema = z.object({
  activeSites: z.number().int().min(0),
  totalAreaRai: z.number().finite().min(0),
  surveyCount: z.number().int().min(0),
  surveyPeriod: surveyPeriodSchema,
});

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

export const dashboardSiteStatusItemSchema = z.object({
  status: z.enum(SITE_STATUS_VALUES),
  count: z.number().int().min(0),
});

export const dashboardSiteStatusSchema = z.object({
  statuses: z.array(dashboardSiteStatusItemSchema),
});

export type DashboardSiteStatusItem = z.infer<typeof dashboardSiteStatusItemSchema>;
export type DashboardSiteStatusResponse = z.infer<typeof dashboardSiteStatusSchema>;

export const dashboardProvinceItemSchema = z.object({
  code: z.string().min(1),
  nameTh: z.string().min(1),
  activeSites: z.number().int().min(0),
  totalAreaRai: z.number().finite().min(0),
});

export const dashboardProvincesSchema = z.object({
  provinces: z.array(dashboardProvinceItemSchema),
});

export type DashboardProvinceItem = z.infer<typeof dashboardProvinceItemSchema>;
export type DashboardProvincesResponse = z.infer<typeof dashboardProvincesSchema>;

export const dashboardSurveyTrendMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  averageCoverPercent: z.number().finite().min(0).max(100).nullable(),
  surveyCount: z.number().int().min(0),
});

export const dashboardSurveyTrendsSchema = z.object({
  surveyPeriod: surveyPeriodSchema,
  months: z.array(dashboardSurveyTrendMonthSchema),
});

export type DashboardSurveyTrendMonth = z.infer<typeof dashboardSurveyTrendMonthSchema>;
export type DashboardSurveyTrendsResponse = z.infer<typeof dashboardSurveyTrendsSchema>;
