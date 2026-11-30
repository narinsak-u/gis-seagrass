import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExtraModels, ApiOperation, ApiProduces, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { AuthGuard, Roles } from '../../auth/auth.module';
import { ApiErrorEnvelope } from '../../platform/http';
import { ExportQueries } from '../application/export-queries';
import { ExportProvinceQueryDto, ExportSurveysQueryDto } from './exports.dto';
import { EXPORT_ERROR_SCHEMA } from './exports.openapi';

interface HeaderWritableResponse {
  setHeader(name: string, value: string): void;
}

function buildCsvAttachmentFilename(prefix: 'sites' | 'surveys', province?: string): string {
  return province ? `${prefix}-${province}.csv` : `${prefix}.csv`;
}

function sendCsvHeaders(response: HeaderWritableResponse, filename: string): void {
  response.setHeader('Content-Type', 'text/csv; charset=utf-8');
  response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
}

@ApiExtraModels(ApiErrorEnvelope)
@ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: EXPORT_ERROR_SCHEMA })
@ApiResponse({ status: 413, description: 'EXPORT_LIMIT_EXCEEDED', schema: EXPORT_ERROR_SCHEMA })
@ApiResponse({ status: 500, description: 'INTERNAL_ERROR', schema: EXPORT_ERROR_SCHEMA })
@Controller('exports')
export class ExportsController {
  constructor(private readonly exportQueries: ExportQueries) {}

  @Get('sites.csv')
  @ApiOperation({ description: 'Public bounded CSV export of active Sites ordered by code ascending (max 10,000 rows).' })
  @ApiQuery({ name: 'province', required: false, type: String, description: 'Optional 2-digit Province code' })
  @ApiProduces('text/csv')
  @ApiResponse({ status: 200, description: 'Sites CSV attachment', content: { 'text/csv': { schema: { type: 'string' } } } })
  async sitesCsv(
    @Query() query: ExportProvinceQueryDto,
    @Res({ passthrough: true }) response: HeaderWritableResponse,
  ): Promise<string> {
    const csv = await this.exportQueries.sitesCsv(query.province);
    sendCsvHeaders(response, buildCsvAttachmentFilename('sites', query.province));
    return csv;
  }

  @Get('surveys.csv')
  @UseGuards(AuthGuard)
  @Roles('viewer', 'editor', 'admin')
  @ApiBearerAuth('access-token')
  @ApiOperation({ description: 'Requires an active viewer, editor, or admin. Bounded CSV export of Surveys for active Sites ordered by surveyed_on DESC, id DESC (max 10,000 rows).' })
  @ApiQuery({ name: 'province', required: false, type: String, description: 'Optional 2-digit Province code' })
  @ApiQuery({ name: 'from', required: false, type: String, description: 'Inclusive Survey start date (YYYY-MM-DD)' })
  @ApiQuery({ name: 'to', required: false, type: String, description: 'Inclusive Survey end date (YYYY-MM-DD)' })
  @ApiProduces('text/csv')
  @ApiResponse({ status: 200, description: 'Surveys CSV attachment', content: { 'text/csv': { schema: { type: 'string' } } } })
  @ApiResponse({ status: 401, description: 'UNAUTHORIZED', schema: EXPORT_ERROR_SCHEMA })
  @ApiResponse({ status: 403, description: 'FORBIDDEN', schema: EXPORT_ERROR_SCHEMA })
  async surveysCsv(
    @Query() query: ExportSurveysQueryDto,
    @Res({ passthrough: true }) response: HeaderWritableResponse,
  ): Promise<string> {
    const csv = await this.exportQueries.surveysCsv(query);
    sendCsvHeaders(response, buildCsvAttachmentFilename('surveys', query.province));
    return csv;
  }
}
