import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiExtraModels, ApiOperation, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { ApiErrorEnvelope } from '../../platform/http';
import { requireValidBbox } from '../../sites';
import { REFERENCE_GEOJSON_REPOSITORY, type ReferenceGeoJsonRepository } from '../application/reference-geojson.repository';

@ApiExtraModels(ApiErrorEnvelope)
@Controller('reference.geojson')
export class ReferenceGeoJsonController {
  constructor(@Inject(REFERENCE_GEOJSON_REPOSITORY) private readonly repository: ReferenceGeoJsonRepository) {}

  @Get()
  @ApiOperation({ description: 'Returns WGS84 reference polygons intersecting bbox. Zoom 0–11 applies topology-preserving simplification dissolved by density and 0.05° spatial cell without dropping features; zoom 12–13 applies per-feature metric topology-preserving simplification; zoom 14–24 returns stored full-detail geometry.' })
  @ApiQuery({ name: 'bbox', required: true, type: String, description: 'minLon,minLat,maxLon,maxLat in WGS84' })
  @ApiQuery({ name: 'zoom', required: true, type: Number, description: 'Integer zoom from 0–24' })
  @ApiResponse({ status: 200, description: 'GeoJSON FeatureCollection of intersecting reference features', schema: { type: 'object', properties: { type: { type: 'string', enum: ['FeatureCollection'] }, features: { type: 'array', items: { type: 'object' } } } } })
  @ApiResponse({ status: 400, description: 'INVALID_BBOX or VALIDATION_ERROR', schema: { type: 'object', properties: { error: { type: 'object' } } } })
  async list(@Query('bbox') bboxValue: unknown, @Query('zoom') zoomValue: unknown) {
    const bbox = requireValidBbox(bboxValue);
    if (typeof zoomValue !== 'string' || !/^(0|[1-9]\d*)$/.test(zoomValue)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid zoom', details: {} });
    }
    const zoom = Number(zoomValue);
    if (zoom > 24) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid zoom', details: {} });
    const rows = await this.repository.withinBbox(bbox, zoom);
    return {
      type: 'FeatureCollection' as const,
      features: rows.map(({ id, sourceFile, density, featureCount, geometry }) => ({
        type: 'Feature' as const,
        id,
        geometry,
        properties: featureCount === undefined ? { sourceFile, density } : { sourceFile, density, featureCount },
      })),
    };
  }
}
