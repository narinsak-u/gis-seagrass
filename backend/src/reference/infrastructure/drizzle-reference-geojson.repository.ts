import { Inject, Injectable } from '@nestjs/common';
import { asc, sql } from 'drizzle-orm';
import { DRIZZLE_DATABASE, referenceFeatures, type DatabaseProvider } from '../../platform/database';
import type { BboxTuple } from '../../sites';
import type { ReferenceGeoJsonRepository, ReferenceGeoJsonRow } from '../application/reference-geojson.repository';

@Injectable()
export class DrizzleReferenceGeoJsonRepository implements ReferenceGeoJsonRepository {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DatabaseProvider['db']) {}

  async withinBbox(bbox: BboxTuple, zoom: number): Promise<ReferenceGeoJsonRow[]> {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    const envelope = sql`ST_MakeEnvelope(${minLon}, ${minLat}, ${maxLon}, ${maxLat}, 4326)`;
    if (zoom <= 11) {
      const midLat = (minLat + maxLat) / 2;
      const toleranceMeters = (156543.03392804097 * Math.cos((midLat * Math.PI) / 180)) / (2 ** zoom);
      const gx = sql<number>`floor(ST_XMin(${referenceFeatures.geom}) * 20)::int`;
      const gy = sql<number>`floor(ST_YMin(${referenceFeatures.geom}) * 20)::int`;
      const rows = await this.db
        .select({
          sourceFile: referenceFeatures.sourceFile,
          density: referenceFeatures.density,
          gx,
          gy,
          featureCount: sql<number>`count(*)::int`,
          geometryJson: sql<string>`ST_AsGeoJSON(ST_Multi(ST_Transform(ST_Union(ST_SimplifyPreserveTopology(${referenceFeatures.geomUtm}, ${toleranceMeters})), 4326)), 5)`,
        })
        .from(referenceFeatures)
        .where(sql`ST_Intersects(${referenceFeatures.geom}, ${envelope})`)
        .groupBy(referenceFeatures.sourceFile, referenceFeatures.density, gx, gy)
        .orderBy(asc(referenceFeatures.sourceFile), asc(referenceFeatures.density), asc(gx), asc(gy));
      return rows.map(({ sourceFile, density, gx: cellX, gy: cellY, featureCount, geometryJson }) => ({
        id: `${sourceFile}:${density}:${cellX}:${cellY}`,
        sourceFile,
        density,
        featureCount,
        geometry: JSON.parse(geometryJson) as ReferenceGeoJsonRow['geometry'],
      }));
    }

    const simplified = zoom < 14
      ? sql`ST_Multi(ST_Transform(ST_SimplifyPreserveTopology(
          ST_Transform(${referenceFeatures.geom}, 3857),
          156543.03392804097 * cos(radians(ST_Y(ST_PointOnSurface(${referenceFeatures.geom})))) / power(2, ${zoom})
        ), 4326))`
      : referenceFeatures.geom;
    return this.db
      .select({
        id: referenceFeatures.sourceRow,
        sourceFile: referenceFeatures.sourceFile,
        density: referenceFeatures.density,
        geometry: sql<ReferenceGeoJsonRow['geometry']>`ST_AsGeoJSON(${simplified}, ${zoom < 14 ? 5 : 15})::jsonb`,
      })
      .from(referenceFeatures)
      .where(sql`ST_Intersects(${referenceFeatures.geom}, ${envelope})`)
      .orderBy(asc(referenceFeatures.sourceRow));
  }
}
