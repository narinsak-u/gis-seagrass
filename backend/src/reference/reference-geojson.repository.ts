import { Inject, Injectable } from '@nestjs/common';
import { asc, sql } from 'drizzle-orm';
import { DRIZZLE_DATABASE, referenceFeatures, type DatabaseProvider } from '../platform/database';
import type { BboxTuple } from '../sites';

export interface ReferenceGeoJsonRow {
  sourceRow: number;
  sourceFile: string;
  density: string;
  geometry: { type: 'MultiPolygon'; coordinates: number[][][][] };
}

@Injectable()
export class ReferenceGeoJsonRepository {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DatabaseProvider['db']) {}

  async withinBbox(bbox: BboxTuple, zoom: number): Promise<ReferenceGeoJsonRow[]> {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    const simplified = zoom < 14
      ? sql`ST_Multi(ST_Transform(ST_SimplifyPreserveTopology(
          ST_Transform(${referenceFeatures.geom}, 3857),
          156543.03392804097 * cos(radians(ST_Y(ST_PointOnSurface(${referenceFeatures.geom})))) / power(2, ${zoom})
        ), 4326))`
      : referenceFeatures.geom;
    return this.db
      .select({
        sourceRow: referenceFeatures.sourceRow,
        sourceFile: referenceFeatures.sourceFile,
        density: referenceFeatures.density,
        geometry: sql<ReferenceGeoJsonRow['geometry']>`ST_AsGeoJSON(${simplified}, ${zoom < 14 ? 5 : 15})::jsonb`,
      })
      .from(referenceFeatures)
      .where(sql`ST_Intersects(${referenceFeatures.geom}, ST_MakeEnvelope(${minLon}, ${minLat}, ${maxLon}, ${maxLat}, 4326))`)
      .orderBy(asc(referenceFeatures.sourceRow));
  }
}
