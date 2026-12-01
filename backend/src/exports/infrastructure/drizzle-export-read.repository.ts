import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, lte, max, sql } from 'drizzle-orm';
import { DRIZZLE_DATABASE, sites, surveys, surveySpecies, type DatabaseProvider } from '../../platform/database';
import type { BboxTuple } from '../../sites';
import type {
  ExportReadRepository,
  SiteCsvExportRow,
  SiteGeoJsonExportFilters,
  SiteGeoJsonExportRow,
  SiteGeoJsonGeometry,
  SurveyCsvExportFilters,
  SurveyCsvExportRow,
} from '../application/export-read.repository';

@Injectable()
export class DrizzleExportReadRepository implements ExportReadRepository {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DatabaseProvider['db']) {}

  private buildActiveSiteWhere(province?: string, bbox?: BboxTuple) {
    const conditions = [isNull(sites.deletedAt)];
    if (province !== undefined) {
      conditions.push(eq(sites.provinceCode, province));
    }
    if (bbox !== undefined) {
      const [minLon, minLat, maxLon, maxLat] = bbox;
      conditions.push(
        sql`ST_Intersects(${sites.geom}, ST_MakeEnvelope(${minLon}, ${minLat}, ${maxLon}, ${maxLat}, 4326))`,
      );
    }
    return and(...conditions);
  }

  private buildLatestDatesCte(siteWhere: ReturnType<typeof and>) {
    return this.db.$with('latest_dates').as(
      this.db
        .select({
          siteId: surveys.siteId,
          latestSurveyedOn: max(surveys.surveyedOn).as('latest_surveyed_on'),
        })
        .from(surveys)
        .innerJoin(sites, eq(surveys.siteId, sites.id))
        .where(siteWhere)
        .groupBy(surveys.siteId),
    );
  }

  async listSitesForCsv(province: string | undefined, limit: number): Promise<SiteCsvExportRow[]> {
    const siteWhere = this.buildActiveSiteWhere(province);
    const latestDates = this.buildLatestDatesCte(siteWhere);

    return this.db
      .with(latestDates)
      .select({
        code: sites.code,
        name: sites.name,
        province_code: sites.provinceCode,
        area_rai: sql<number>`${sites.areaRai}::float8`,
        version: sites.version,
        coverPercentages: sql<number[]>`COALESCE(array_agg(${surveys.coverPercent}::float8) FILTER (WHERE ${surveys.id} IS NOT NULL), ARRAY[]::float8[])`,
      })
      .from(sites)
      .leftJoin(latestDates, eq(sites.id, latestDates.siteId))
      .leftJoin(
        surveys,
        and(
          eq(surveys.siteId, latestDates.siteId),
          eq(surveys.surveyedOn, latestDates.latestSurveyedOn),
        ),
      )
      .where(siteWhere)
      .groupBy(sites.id)
      .orderBy(asc(sites.code))
      .limit(limit);
  }

  async listSitesForGeoJson(filters: SiteGeoJsonExportFilters, limit: number): Promise<SiteGeoJsonExportRow[]> {
    const siteWhere = this.buildActiveSiteWhere(filters.province, filters.bbox);
    const latestDates = this.buildLatestDatesCte(siteWhere);

    return this.db
      .with(latestDates)
      .select({
        code: sites.code,
        name: sites.name,
        province_code: sites.provinceCode,
        area_rai: sql<number>`${sites.areaRai}::float8`,
        version: sites.version,
        coverPercentages: sql<number[]>`COALESCE(array_agg(${surveys.coverPercent}::float8) FILTER (WHERE ${surveys.id} IS NOT NULL), ARRAY[]::float8[])`,
        geometry: sql<SiteGeoJsonGeometry>`ST_AsGeoJSON(${sites.geom}, 15)::jsonb`,
      })
      .from(sites)
      .leftJoin(latestDates, eq(sites.id, latestDates.siteId))
      .leftJoin(
        surveys,
        and(
          eq(surveys.siteId, latestDates.siteId),
          eq(surveys.surveyedOn, latestDates.latestSurveyedOn),
        ),
      )
      .where(siteWhere)
      .groupBy(sites.id)
      .orderBy(asc(sites.code))
      .limit(limit);
  }

  async listSurveysForCsv(filters: SurveyCsvExportFilters, limit: number): Promise<SurveyCsvExportRow[]> {
    const conditions = [isNull(sites.deletedAt)];
    if (filters.province !== undefined) {
      conditions.push(eq(sites.provinceCode, filters.province));
    }
    if (filters.from !== undefined && filters.to !== undefined) {
      conditions.push(gte(surveys.surveyedOn, filters.from), lte(surveys.surveyedOn, filters.to));
    }

    return this.db
      .select({
        site_code: sites.code,
        survey_id: sql<string>`${surveys.id}::text`,
        surveyed_on: surveys.surveyedOn,
        cover_percent: sql<number>`${surveys.coverPercent}::float8`,
        lon: sql<number>`ST_X(${surveys.geom})::float8`,
        lat: sql<number>`ST_Y(${surveys.geom})::float8`,
        species: sql<string[]>`COALESCE(array_agg(${surveySpecies.speciesCode} ORDER BY ${surveySpecies.speciesCode}) FILTER (WHERE ${surveySpecies.speciesCode} IS NOT NULL), ARRAY[]::text[])`,
      })
      .from(surveys)
      .innerJoin(sites, eq(surveys.siteId, sites.id))
      .leftJoin(surveySpecies, eq(surveySpecies.surveyId, surveys.id))
      .where(and(...conditions))
      .groupBy(surveys.id, sites.code)
      .orderBy(desc(surveys.surveyedOn), desc(surveys.id))
      .limit(limit);
  }
}
