import type { SchemaObject } from '@nestjs/swagger';

export const EXPORT_ERROR_SCHEMA = { $ref: '#/components/schemas/ApiErrorEnvelope' } as const;

export const EXPORT_SITE_FEATURE_COLLECTION_SCHEMA = {
  type: 'object',
  required: ['type', 'features'],
  properties: {
    type: { type: 'string', enum: ['FeatureCollection'] },
    features: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'geometry', 'properties'],
        properties: {
          type: { type: 'string', enum: ['Feature'] },
          geometry: {
            type: 'object',
            required: ['type', 'coordinates'],
            properties: {
              type: { type: 'string', enum: ['MultiPolygon'] },
              coordinates: {
                type: 'array',
                items: {
                  type: 'array',
                  items: {
                    type: 'array',
                    items: {
                      type: 'array',
                      items: { type: 'number' },
                    },
                  },
                },
              },
            },
          },
          properties: {
            type: 'object',
            required: ['code', 'name', 'province_code', 'area_rai', 'version', 'siteStatus'],
            properties: {
              code: { type: 'string' },
              name: { type: 'string' },
              province_code: { type: 'string' },
              area_rai: { type: 'number' },
              version: { type: 'integer' },
              siteStatus: { type: 'string', enum: ['very_good', 'good', 'fair', 'poor', 'no_data'] },
            },
          },
        },
      },
    },
  },
} satisfies SchemaObject;
