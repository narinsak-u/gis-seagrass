export const DASHBOARD_READ_REPOSITORY = Symbol('DASHBOARD_READ_REPOSITORY');

export interface DashboardDateRangeFilters {
  province?: string;
  from: string;
  to: string;
}

export interface DashboardSummaryCounts {
  activeSites: number;
  totalAreaRai: number;
  surveyCount: number;
}

export interface DashboardProvinceRow {
  code: string;
  nameTh: string;
  activeSites: number;
  totalAreaRai: number;
}

export interface DashboardSurveyTrendRow {
  month: string;
  averageCoverPercent: number | null;
  surveyCount: number;
}

export interface DashboardReadRepository {
  summary(filters: DashboardDateRangeFilters): Promise<DashboardSummaryCounts>;
  activeSiteLatestCoverPercentages(province?: string): Promise<ReadonlyArray<readonly number[]>>;
  provinces(province?: string): Promise<DashboardProvinceRow[]>;
  surveyTrends(filters: DashboardDateRangeFilters): Promise<DashboardSurveyTrendRow[]>;
}
