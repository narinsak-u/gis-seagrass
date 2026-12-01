import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, isNull, lte, max, sql } from 'drizzle-orm';
import { DRIZZLE_DATABASE, provinces, sites, surveys, type DatabaseProvider } from '../../platform/database';
import type {
  DashboardDateRangeFilters,
  DashboardProvinceRow,
  DashboardReadRepository,
  DashboardSummaryCounts,
  DashboardSurveyTrendRow,
} from '../application/dashboard-read.repository';

@Injectable()
export class DrizzleDashboardReadRepository implements DashboardReadRepository {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DatabaseProvider['db']) {}

  async summary({ province, from, to }: DashboardDateRangeFilters): Promise<DashboardSummaryCounts> {
    const siteConditions = [isNull(sites.deletedAt)];
    const surveyConditions = [
      isNull(sites.deletedAt),
      gte(surveys.surveyedOn, from),
      lte(surveys.surveyedOn, to),
    ];
    if (province !== undefined) {
      siteConditions.push(eq(sites.provinceCode, province));
      surveyConditions.push(eq(sites.provinceCode, province));
    }

    const [siteRows, surveyRows] = await Promise.all([
      this.db
        .select({
          activeSites: sql<number>`count(*)::int`,
          totalAreaRai: sql<number>`COALESCE(SUM(${sites.areaRai}), 0)::float8`,
        })
        .from(sites)
        .where(and(...siteConditions)),
      this.db
        .select({
          surveyCount: sql<number>`count(*)::int`,
        })
        .from(surveys)
        .innerJoin(sites, eq(surveys.siteId, sites.id))
        .where(and(...surveyConditions)),
    ]);

    return {
      activeSites: siteRows[0]?.activeSites ?? 0,
      totalAreaRai: siteRows[0]?.totalAreaRai ?? 0,
      surveyCount: surveyRows[0]?.surveyCount ?? 0,
    };
  }

  async activeSiteLatestCoverPercentages(province?: string): Promise<ReadonlyArray<readonly number[]>> {
    const siteConditions = [isNull(sites.deletedAt)];
    if (province !== undefined) {
      siteConditions.push(eq(sites.provinceCode, province));
    }
    const siteWhere = and(...siteConditions);

    const latestDates = this.db.$with('latest_dates').as(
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

    const rows = await this.db
      .with(latestDates)
      .select({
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
      .groupBy(sites.id);

    return rows.map((row) => row.coverPercentages);
  }

  async provinces(province?: string): Promise<DashboardProvinceRow[]> {
    const baseQuery = this.db
      .select({
        code: provinces.code,
        nameTh: provinces.nameTh,
        activeSites: sql<number>`count(${sites.id})::int`,
        totalAreaRai: sql<number>`COALESCE(SUM(${sites.areaRai}), 0)::float8`,
      })
      .from(provinces)
      .leftJoin(
        sites,
        and(eq(sites.provinceCode, provinces.code), isNull(sites.deletedAt)),
      );

    const filteredQuery = province !== undefined ? baseQuery.where(eq(provinces.code, province)) : baseQuery;

    return filteredQuery
      .groupBy(provinces.code, provinces.nameTh)
      .orderBy(asc(provinces.code));
  }

  async surveyTrends({ province, from, to }: DashboardDateRangeFilters): Promise<DashboardSurveyTrendRow[]> {
    const conditions = [
      isNull(sites.deletedAt),
      gte(surveys.surveyedOn, from),
      lte(surveys.surveyedOn, to),
    ];
    if (province !== undefined) {
      conditions.push(eq(sites.provinceCode, province));
    }

    const monthExpr = sql<string>`to_char(${surveys.surveyedOn}, 'YYYY-MM')`;

    return this.db
      .select({
        month: monthExpr,
        averageCoverPercent: sql<number>`ROUND(AVG(${surveys.coverPercent}), 2)::float8`,
        surveyCount: sql<number>`count(*)::int`,
      })
      .from(surveys)
      .innerJoin(sites, eq(surveys.siteId, sites.id))
      .where(and(...conditions))
      .groupBy(monthExpr)
      .orderBy(asc(monthExpr));
  }
}
