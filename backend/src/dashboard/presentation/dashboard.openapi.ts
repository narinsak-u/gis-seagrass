import type { SchemaObject } from '@nestjs/swagger';

export const DASHBOARD_ERROR_SCHEMA = { $ref: '#/components/schemas/ApiErrorEnvelope' } as const;

const surveyPeriodSchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string', format: 'date' },
    to: { type: 'string', format: 'date' },
  },
} satisfies SchemaObject;

export const DASHBOARD_SUMMARY_SCHEMA = {
  type: 'object',
  required: ['activeSites', 'totalAreaRai', 'surveyCount', 'surveyPeriod'],
  properties: {
    activeSites: { type: 'integer', minimum: 0 },
    totalAreaRai: { type: 'number', minimum: 0 },
    surveyCount: { type: 'integer', minimum: 0 },
    surveyPeriod: surveyPeriodSchema,
  },
} satisfies SchemaObject;

export const DASHBOARD_SITE_STATUS_SCHEMA = {
  type: 'object',
  required: ['statuses'],
  properties: {
    statuses: {
      type: 'array',
      items: {
        type: 'object',
        required: ['status', 'count'],
        properties: {
          status: { type: 'string', enum: ['very_good', 'good', 'fair', 'poor', 'no_data'] },
          count: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
} satisfies SchemaObject;

export const DASHBOARD_PROVINCES_SCHEMA = {
  type: 'object',
  required: ['provinces'],
  properties: {
    provinces: {
      type: 'array',
      items: {
        type: 'object',
        required: ['code', 'nameTh', 'activeSites', 'totalAreaRai'],
        properties: {
          code: { type: 'string' },
          nameTh: { type: 'string' },
          activeSites: { type: 'integer', minimum: 0 },
          totalAreaRai: { type: 'number', minimum: 0 },
        },
      },
    },
  },
} satisfies SchemaObject;

export const DASHBOARD_SURVEY_TRENDS_SCHEMA = {
  type: 'object',
  required: ['surveyPeriod', 'months'],
  properties: {
    surveyPeriod: surveyPeriodSchema,
    months: {
      type: 'array',
      items: {
        type: 'object',
        required: ['month', 'averageCoverPercent', 'surveyCount'],
        properties: {
          month: { type: 'string', pattern: '^\\d{4}-\\d{2}$' },
          averageCoverPercent: { type: 'number', nullable: true },
          surveyCount: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
} satisfies SchemaObject;
