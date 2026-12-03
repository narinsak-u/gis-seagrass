import { Inject, Injectable } from '@nestjs/common';
import { asc, sql } from 'drizzle-orm';
import { DRIZZLE_DATABASE, surveys, type DatabaseProvider } from '../../platform/database';
import { SURVEY_VIEWPORT_LIMIT, type SurveyViewportBbox, type SurveyViewportRepository } from '../application/survey-viewport.repository';

@Injectable()
export class DrizzleSurveyViewportRepository implements SurveyViewportRepository {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DatabaseProvider['db']) {}

  async withinBbox([minLon, minLat, maxLon, maxLat]: SurveyViewportBbox) {
    return this.db
      .select({
        id: surveys.id,
        geometry: sql<{ type: 'Point'; coordinates: [number, number] }>`ST_AsGeoJSON(${surveys.geom}, 15)::jsonb`,
      })
      .from(surveys)
      .where(sql`ST_Intersects(${surveys.geom}, ST_MakeEnvelope(${minLon}, ${minLat}, ${maxLon}, ${maxLat}, 4326))`)
      .orderBy(asc(surveys.id))
      .limit(SURVEY_VIEWPORT_LIMIT);
  }
}
