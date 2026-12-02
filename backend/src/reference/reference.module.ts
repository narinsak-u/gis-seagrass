import { type DynamicModule, Module } from '@nestjs/common';
import { ReferenceGeoJsonController } from './reference-geojson.controller';
import { ReferenceGeoJsonRepository } from './reference-geojson.repository';

@Module({})
export class ReferenceModule {
  static register(databaseModule: DynamicModule): DynamicModule {
    return {
      module: ReferenceModule,
      imports: [databaseModule],
      controllers: [ReferenceGeoJsonController],
      providers: [ReferenceGeoJsonRepository],
    };
  }
}
