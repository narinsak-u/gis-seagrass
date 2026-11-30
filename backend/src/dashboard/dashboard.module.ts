import { type DynamicModule, Module } from '@nestjs/common';
import { DashboardQueries } from './application/dashboard-queries';
import { DASHBOARD_READ_REPOSITORY, type DashboardReadRepository } from './application/dashboard-read.repository';
import { DrizzleDashboardReadRepository } from './infrastructure/drizzle-dashboard-read.repository';
import { DashboardController } from './presentation/dashboard.controller';

@Module({})
export class DashboardModule {
  static register(databaseModule: DynamicModule): DynamicModule {
    return {
      module: DashboardModule,
      imports: [databaseModule],
      controllers: [DashboardController],
      providers: [
        { provide: DASHBOARD_READ_REPOSITORY, useClass: DrizzleDashboardReadRepository },
        {
          provide: DashboardQueries,
          useFactory: (repository: DashboardReadRepository) => new DashboardQueries(repository),
          inject: [DASHBOARD_READ_REPOSITORY],
        },
      ],
    };
  }
}
