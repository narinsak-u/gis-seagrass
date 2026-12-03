import type { SiteWriteTransaction } from '../../site-survey-workflows';

export interface SiteSurveyConstraintRepository {
  hasSurveys(tx: SiteWriteTransaction, siteId: string): Promise<boolean>;
  surveysOutside(tx: SiteWriteTransaction, siteId: string, geometry: string): Promise<string[]>;
}

export const SITE_SURVEY_CONSTRAINT_REPOSITORY = Symbol('SITE_SURVEY_CONSTRAINT_REPOSITORY');
