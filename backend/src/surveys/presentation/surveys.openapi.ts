export const SURVEY_ERROR_SCHEMA = {
  type: 'object', required: ['error'], properties: {
    error: { type: 'object', required: ['code', 'message', 'details'], properties: {
      code: { type: 'string' }, message: { type: 'string' }, details: { type: 'object', additionalProperties: true },
    } },
  },
};
export const SURVEY_VIEWPORT_SCHEMA = {
  type: 'object',
  required: ['type', 'features', 'limit'],
  properties: {
    type: { type: 'string', enum: ['FeatureCollection'] },
    limit: { type: 'integer', example: 1000 },
    features: {
      type: 'array',
      maxItems: 1000,
      items: {
        type: 'object',
        required: ['type', 'id', 'geometry', 'properties'],
        properties: {
          type: { type: 'string', enum: ['Feature'] },
          id: { type: 'string', pattern: '^[1-9][0-9]*$' },
          geometry: {
            type: 'object',
            required: ['type', 'coordinates'],
            properties: { type: { type: 'string', enum: ['Point'] }, coordinates: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } } },
          },
          properties: { type: 'object', required: ['id'], properties: { id: { type: 'string' } }, additionalProperties: false },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

const survey = {
  type: 'object', required: ['id', 'lon', 'lat', 'surveyed_on', 'cover_percent', 'species', 'note'], properties: {
    id: { type: 'string', pattern: '^[1-9][0-9]*$' }, lon: { type: 'number', minimum: -180, maximum: 180 },
    lat: { type: 'number', minimum: -90, maximum: 90 }, surveyed_on: { type: 'string', format: 'date' },
    cover_percent: { type: 'number', minimum: 0, maximum: 100 }, species: { type: 'array', items: { type: 'string' } },
    note: { type: 'string', nullable: true },
  }, additionalProperties: false,
};
const surveyListItem = {
  ...survey,
  required: [...survey.required, 'created_by'],
  properties: { ...survey.properties, created_by: { type: 'string', format: 'uuid', nullable: true } },
};

export const SURVEY_LIST_SCHEMA = {
  type: 'object', required: ['items', 'total', 'page'], properties: {
    items: { type: 'array', items: surveyListItem }, total: { type: 'integer' }, page: { type: 'integer' },
  },
};
export const SURVEY_WRITE_SCHEMA = {
  ...survey,
  required: [...survey.required, 'siteStatus'],
  properties: { ...survey.properties, siteStatus: { type: 'string', enum: ['very_good', 'good', 'fair', 'poor', 'no_data'] } },
};
export const SURVEY_CREATE_BODY_SCHEMA = {
  type: 'object', required: ['lon', 'lat', 'surveyed_on', 'cover_percent', 'species'],
  properties: {
    lon: { type: 'number', minimum: -180, maximum: 180 }, lat: { type: 'number', minimum: -90, maximum: 90 },
    surveyed_on: { type: 'string', format: 'date' }, cover_percent: { type: 'number', minimum: 0, maximum: 100 },
    species: { type: 'array', items: { type: 'string' } }, note: { type: 'string', nullable: true },
  }, additionalProperties: false,
};
export const SURVEY_PATCH_BODY_SCHEMA = {
  ...SURVEY_CREATE_BODY_SCHEMA,
  required: [],
  minProperties: 1,
  anyOf: [
    { required: ['lon', 'lat'] },
    { not: { anyOf: [{ required: ['lon'] }, { required: ['lat'] }] } },
  ],
};
