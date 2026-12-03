export const SURVEY_VIEWPORT_LIMIT = 1000;

export type SurveyViewportBbox = readonly [number, number, number, number];

export interface SurveyViewportRepository {
  withinBbox(bbox: SurveyViewportBbox): Promise<Array<{
    id: bigint;
    geometry: { type: 'Point'; coordinates: [number, number] };
  }>>;
}

export const SURVEY_VIEWPORT_REPOSITORY = Symbol('SURVEY_VIEWPORT_REPOSITORY');
