import { Controller, Get, Query } from '@nestjs/common';
import { ApiExtraModels, ApiOperation, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { ApiErrorEnvelope } from '../../platform/http';
import {
  DashboardQueries,
  type DashboardProvincesResponse,
  type DashboardSiteStatusResponse,
  type DashboardSummaryResponse,
  type DashboardSurveyTrendsResponse,
} from '../application/dashboard-queries';
import { DashboardDateRangeQueryDto, DashboardProvinceQueryDto } from './dashboard.dto';
import {
  DASHBOARD_ERROR_SCHEMA,
  DASHBOARD_PROVINCES_SCHEMA,
  DASHBOARD_SITE_STATUS_SCHEMA,
  DASHBOARD_SUMMARY_SCHEMA,
  DASHBOARD_SURVEY_TRENDS_SCHEMA,
} from './dashboard.openapi';

@ApiExtraModels(ApiErrorEnvelope)
@ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: DASHBOARD_ERROR_SCHEMA })
@ApiResponse({ status: 500, description: 'INTERNAL_ERROR', schema: DASHBOARD_ERROR_SCHEMA })
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardQueries: DashboardQueries) {}

  @Get('summary')
  @ApiOperation({ description: 'Public aggregate summary for active Sites and date-filtered Surveys.' })
  @ApiQuery({ name: 'province', required: false, type: String, description: 'Optional 2-digit Province code' })
  @ApiQuery({ name: 'from', required: false, type: String, description: 'Inclusive Survey start date (YYYY-MM-DD)' })
  @ApiQuery({ name: 'to', required: false, type: String, description: 'Inclusive Survey end date (YYYY-MM-DD)' })
  @ApiResponse({ status: 200, description: 'Dashboard summary metrics', schema: DASHBOARD_SUMMARY_SCHEMA })
  async summary(@Query() query: DashboardDateRangeQueryDto): Promise<DashboardSummaryResponse> {
    return this.dashboardQueries.summary(query);
  }

  @Get('site-status')
  @ApiOperation({ description: 'Public current Site status distribution across all five canonical statuses.' })
  @ApiQuery({ name: 'province', required: false, type: String, description: 'Optional 2-digit Province code' })
  @ApiResponse({ status: 200, description: 'Current Site status counts', schema: DASHBOARD_SITE_STATUS_SCHEMA })
  async siteStatus(@Query() query: DashboardProvinceQueryDto): Promise<DashboardSiteStatusResponse> {
    return this.dashboardQueries.siteStatus(query.province);
  }

  @Get('provinces')
  @ApiOperation({ description: 'Public per-Province active Site counts and total area ordered by Province code.' })
  @ApiQuery({ name: 'province', required: false, type: String, description: 'Optional 2-digit Province code' })
  @ApiResponse({ status: 200, description: 'Province summary list', schema: DASHBOARD_PROVINCES_SCHEMA })
  async provinces(@Query() query: DashboardProvinceQueryDto): Promise<DashboardProvincesResponse> {
    return this.dashboardQueries.provinces(query.province);
  }

  @Get('survey-trends')
  @ApiOperation({ description: 'Public continuous zero-filled monthly Survey cover trend binned by surveyed_on.' })
  @ApiQuery({ name: 'province', required: false, type: String, description: 'Optional 2-digit Province code' })
  @ApiQuery({ name: 'from', required: false, type: String, description: 'Inclusive Survey start date (YYYY-MM-DD)' })
  @ApiQuery({ name: 'to', required: false, type: String, description: 'Inclusive Survey end date (YYYY-MM-DD)' })
  @ApiResponse({ status: 200, description: 'Monthly Survey cover trend', schema: DASHBOARD_SURVEY_TRENDS_SCHEMA })
  async surveyTrends(@Query() query: DashboardDateRangeQueryDto): Promise<DashboardSurveyTrendsResponse> {
    return this.dashboardQueries.surveyTrends(query);
  }
}
