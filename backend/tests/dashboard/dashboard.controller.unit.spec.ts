import { afterAll, beforeAll, expect, test } from 'vitest';
import { BadRequestException, Module, ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { DashboardQueries } from '../../src/dashboard/application/dashboard-queries';
import type { DashboardReadRepository } from '../../src/dashboard/application/dashboard-read.repository';
import { DashboardController } from '../../src/dashboard/presentation/dashboard.controller';
import { ApiErrorFilter } from '../../src/platform/errors/error.filter';

const stubRepository: DashboardReadRepository = {
  summary: async () => ({ activeSites: 3, totalAreaRai: 12.345, surveyCount: 7 }),
  activeSiteLatestCoverPercentages: async () => [[80], [50], []],
  provinces: async (province) => (
    province === '99'
      ? []
      : [{ code: '81', nameTh: 'กระบี่', activeSites: 3, totalAreaRai: 12.345 }]
  ),
  surveyTrends: async () => [{ month: '2026-01', averageCoverPercent: 55.555, surveyCount: 2 }],
};

class TestDashboardModule {}
Module({
  controllers: [DashboardController],
  providers: [
    { provide: APP_FILTER, useClass: ApiErrorFilter },
    {
      provide: APP_PIPE,
      useFactory: () => new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: false },
        exceptionFactory: () => new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: {},
        }),
      }),
    },
    { provide: DashboardQueries, useFactory: () => new DashboardQueries(stubRepository) },
  ],
})(TestDashboardModule);

let app: INestApplication;
let origin = '';

beforeAll(async () => {
  app = await NestFactory.create(TestDashboardModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (!address || typeof address !== 'object') throw new Error('Failed to bind test server');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app.close();
});

test('GET /dashboard/* endpoints return expected shapes and allow unknown 2-digit province codes with 200', async () => {
  const summary = await fetch(`${origin}/dashboard/summary?province=99&from=2026-01-01&to=2026-02-28`);
  expect(summary.status).toBe(200);
  expect(await summary.json()).toStrictEqual({
    activeSites: 3,
    totalAreaRai: 12.35,
    surveyCount: 7,
    surveyPeriod: { from: '2026-01-01', to: '2026-02-28' },
  });

  const statuses = await fetch(`${origin}/dashboard/site-status?province=81`);
  expect(statuses.status).toBe(200);
  expect(await statuses.json()).toStrictEqual({
    statuses: [
      { status: 'very_good', count: 1 },
      { status: 'good', count: 1 },
      { status: 'fair', count: 0 },
      { status: 'poor', count: 0 },
      { status: 'no_data', count: 1 },
    ],
  });

  const provinces = await fetch(`${origin}/dashboard/provinces?province=99`);
  expect(provinces.status).toBe(200);
  expect(await provinces.json()).toStrictEqual({ provinces: [] });

  const trends = await fetch(`${origin}/dashboard/survey-trends?from=2026-01-01&to=2026-02-28`);
  expect(trends.status).toBe(200);
  expect(await trends.json()).toStrictEqual({
    surveyPeriod: { from: '2026-01-01', to: '2026-02-28' },
    months: [
      { month: '2026-01', averageCoverPercent: 55.56, surveyCount: 2 },
      { month: '2026-02', averageCoverPercent: null, surveyCount: 0 },
    ],
  });
});

test('GET /dashboard/* rejects malformed province, invalid dates, half-specified ranges, and unknown params with 400 VALIDATION_ERROR', async () => {
  const invalidPaths = [
    '/dashboard/summary?province=8',
    '/dashboard/summary?province=811',
    '/dashboard/summary?province=AB',
    '/dashboard/summary?province=',
    '/dashboard/summary?province=81&province=82',
    '/dashboard/summary?from=2026-01-01',
    '/dashboard/summary?to=2026-01-31',
    '/dashboard/summary?from=2026-02-29&to=2026-03-01',
    '/dashboard/summary?from=2026-03-02&to=2026-03-01',
    '/dashboard/summary?from=2016-01-01&to=2026-01-31',
    '/dashboard/summary?unknown=1',
    '/dashboard/site-status?province=x',
    '/dashboard/site-status?from=2026-01-01',
    '/dashboard/provinces?province=123',
    '/dashboard/provinces?extra=1',
    '/dashboard/survey-trends?from=2026-01-01',
    '/dashboard/survey-trends?unknown=1',
  ];

  for (const path of invalidPaths) {
    const response = await fetch(`${origin}${path}`);
    expect(response.status, `expected 400 for ${path}`).toBe(400);
    expect(await response.json()).toStrictEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: {} },
    });
  }
});

test('Swagger document exposes all four dashboard operations and schemas', () => {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('Test').setVersion('1.0').build(),
  );
  const paths = document.paths as Record<string, { get?: { parameters?: Array<{ name: string }>; responses?: Record<string, unknown> } }>;
  expect(Object.keys(paths).sort()).toStrictEqual([
    '/dashboard/provinces',
    '/dashboard/site-status',
    '/dashboard/summary',
    '/dashboard/survey-trends',
  ]);
  expect(new Set(paths['/dashboard/summary']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province', 'from', 'to']));
  expect(new Set(paths['/dashboard/site-status']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province']));
  expect(new Set(paths['/dashboard/provinces']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province']));
  expect(new Set(paths['/dashboard/survey-trends']?.get?.parameters?.map((p) => p.name))).toStrictEqual(new Set(['province', 'from', 'to']));
  for (const path of ['/dashboard/summary', '/dashboard/site-status', '/dashboard/provinces', '/dashboard/survey-trends']) {
    const responses = paths[path]?.get?.responses;
    expect(responses?.['200']).toBeTruthy();
    expect(responses?.['400']).toBeTruthy();
    expect(responses?.['500']).toBeTruthy();
  }
  expect(document.components?.schemas?.ApiErrorEnvelope).toBeTruthy();
});
