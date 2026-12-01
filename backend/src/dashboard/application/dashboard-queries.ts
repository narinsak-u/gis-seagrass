import { deriveSiteStatus, type SiteStatus } from '../../sites';
import type { DashboardProvinceRow, DashboardReadRepository, DashboardSurveyTrendRow } from './dashboard-read.repository';
import { enumerateMonths, resolveDateRange, type SurveyPeriod } from './date-range';

const CANONICAL_STATUSES: readonly SiteStatus[] = ['very_good', 'good', 'fair', 'poor', 'no_data'];

export interface DashboardSummaryResponse {
  activeSites: number;
  totalAreaRai: number;
  surveyCount: number;
  surveyPeriod: SurveyPeriod;
}

export interface DashboardSiteStatusBucket {
  status: SiteStatus;
  count: number;
}

export interface DashboardSiteStatusResponse {
  statuses: DashboardSiteStatusBucket[];
}

export interface DashboardProvincesResponse {
  provinces: DashboardProvinceRow[];
}

export interface DashboardSurveyTrendsResponse {
  surveyPeriod: SurveyPeriod;
  months: DashboardSurveyTrendRow[];
}

function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Application read queries for Step 8 dashboard aggregations.
 */
export class DashboardQueries {
  constructor(private readonly repository: DashboardReadRepository) {}

  async summary(filters: { province?: string; from?: string; to?: string }): Promise<DashboardSummaryResponse> {
    const surveyPeriod = resolveDateRange(filters.from, filters.to);
    const counts = await this.repository.summary({
      province: filters.province,
      from: surveyPeriod.from,
      to: surveyPeriod.to,
    });
    return {
      activeSites: counts.activeSites,
      totalAreaRai: roundToTwoDecimals(counts.totalAreaRai),
      surveyCount: counts.surveyCount,
      surveyPeriod,
    };
  }

  async siteStatus(province?: string): Promise<DashboardSiteStatusResponse> {
    const siteCoverGroups = await this.repository.activeSiteLatestCoverPercentages(province);
    const counts = new Map<SiteStatus, number>(CANONICAL_STATUSES.map((status) => [status, 0]));
    for (const coverPercentages of siteCoverGroups) {
      const status = deriveSiteStatus(coverPercentages);
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return {
      statuses: CANONICAL_STATUSES.map((status) => ({
        status,
        count: counts.get(status) ?? 0,
      })),
    };
  }

  async provinces(province?: string): Promise<DashboardProvincesResponse> {
    const rows = await this.repository.provinces(province);
    return {
      provinces: rows.map((row) => ({
        code: row.code,
        nameTh: row.nameTh,
        activeSites: row.activeSites,
        totalAreaRai: roundToTwoDecimals(row.totalAreaRai),
      })),
    };
  }

  async surveyTrends(filters: { province?: string; from?: string; to?: string }): Promise<DashboardSurveyTrendsResponse> {
    const surveyPeriod = resolveDateRange(filters.from, filters.to);
    const rows = await this.repository.surveyTrends({
      province: filters.province,
      from: surveyPeriod.from,
      to: surveyPeriod.to,
    });
    const byMonth = new Map(rows.map((row) => [row.month, row]));
    const months = enumerateMonths(surveyPeriod.from, surveyPeriod.to).map((month): DashboardSurveyTrendRow => {
      const row = byMonth.get(month);
      if (!row || row.surveyCount === 0 || row.averageCoverPercent === null) {
        return { month, averageCoverPercent: null, surveyCount: 0 };
      }
      return {
        month,
        averageCoverPercent: roundToTwoDecimals(row.averageCoverPercent),
        surveyCount: row.surveyCount,
      };
    });
    return { surveyPeriod, months };
  }
}
