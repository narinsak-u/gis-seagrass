import { type DynamicModule, Module } from '@nestjs/common';
import { REFERENCE_GEOJSON_REPOSITORY } from './application/reference-geojson.repository';
import { DrizzleReferenceGeoJsonRepository } from './infrastructure/drizzle-reference-geojson.repository';
import { ReferenceGeoJsonController } from './presentation/reference-geojson.controller';

@Module({})
export class ReferenceModule {
  static register(databaseModule: DynamicModule): DynamicModule {
    return {
      module: ReferenceModule,
      imports: [databaseModule],
      controllers: [ReferenceGeoJsonController],
      providers: [{ provide: REFERENCE_GEOJSON_REPOSITORY, useClass: DrizzleReferenceGeoJsonRepository }],
    };
  }
}
