import { type DynamicModule, Module } from '@nestjs/common';
import { ExportQueries } from './application/export-queries';
import { EXPORT_READ_REPOSITORY, type ExportReadRepository } from './application/export-read.repository';
import { DrizzleExportReadRepository } from './infrastructure/drizzle-export-read.repository';
import { ExportsController } from './presentation/exports.controller';

@Module({})
export class ExportsModule {
  static register(databaseModule: DynamicModule, authModule: DynamicModule): DynamicModule {
    return {
      module: ExportsModule,
      imports: [databaseModule, authModule],
      controllers: [ExportsController],
      providers: [
        { provide: EXPORT_READ_REPOSITORY, useClass: DrizzleExportReadRepository },
        {
          provide: ExportQueries,
          useFactory: (repository: ExportReadRepository) => new ExportQueries(repository),
          inject: [EXPORT_READ_REPOSITORY],
        },
      ],
    };
  }
}
