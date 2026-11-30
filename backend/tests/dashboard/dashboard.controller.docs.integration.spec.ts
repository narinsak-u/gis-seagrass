import { afterAll, beforeAll, expect, test } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../src/app.module';
import { createDatabaseProvider, runMigrations, type DatabaseProvider } from '../../src/platform/database';
import { setupSwagger } from '../../src/swagger';

const testDatabaseUrl = process.env.IMPORT_TEST_DATABASE_URL;
const integration = testDatabaseUrl ? test : test.skip;
let app: INestApplication | undefined;
let database: DatabaseProvider | undefined;
let origin = '';

beforeAll(async () => {
  process.env.JWT_SECRET ??= 'isolated-integration-signing-secret-32-bytes';
  if (!testDatabaseUrl) return;
  const url = new URL(testDatabaseUrl);
  process.env.PGHOST = url.hostname;
  process.env.PGPORT = url.port || '5432';
  process.env.PGUSER = decodeURIComponent(url.username);
  process.env.PGPASSWORD = decodeURIComponent(url.password);
  process.env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
  database = createDatabaseProvider();
  await runMigrations(database);
  app = await NestFactory.create(AppModule.register(database), { logger: false });
  setupSwagger(app);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  expect(address && typeof address === 'object').toBeTruthy();
  origin = `http://127.0.0.1:${(address as { port: number }).port}`;
});

afterAll(async () => {
  if (app) await app.close();
  else await database?.close();
});

integration('Swagger OpenAPI document exposes all four dashboard endpoints and schemas', async () => {
  const documentResponse = await fetch(`${origin}/docs-json`);
  expect(documentResponse.status).toBe(200);
  const document = (await documentResponse.json()) as OpenApiDocument;
  const paths = document.paths;

  const summary = paths['/dashboard/summary']?.get!;
  const siteStatus = paths['/dashboard/site-status']?.get!;
  const provinces = paths['/dashboard/provinces']?.get!;
  const surveyTrends = paths['/dashboard/survey-trends']?.get!;
  expect(summary && siteStatus && provinces && surveyTrends).toBeTruthy();

  expect(new Set(summary.parameters?.map(({ name }) => name))).toStrictEqual(new Set(['province', 'from', 'to']));
  expect(new Set(siteStatus.parameters?.map(({ name }) => name))).toStrictEqual(new Set(['province']));
  expect(new Set(provinces.parameters?.map(({ name }) => name))).toStrictEqual(new Set(['province']));
  expect(new Set(surveyTrends.parameters?.map(({ name }) => name))).toStrictEqual(new Set(['province', 'from', 'to']));

  const summarySchema = summary.responses?.['200']?.content?.['application/json']?.schema!;
  expect(summarySchema.required).toStrictEqual(['activeSites', 'totalAreaRai', 'surveyCount', 'surveyPeriod']);

  const statusSchema = siteStatus.responses?.['200']?.content?.['application/json']?.schema!;
  expect(statusSchema.required).toStrictEqual(['statuses']);
  expect(statusSchema.properties?.statuses?.items?.properties?.status?.enum).toStrictEqual([
    'very_good',
    'good',
    'fair',
    'poor',
    'no_data',
  ]);

  const provincesSchema = provinces.responses?.['200']?.content?.['application/json']?.schema!;
  expect(provincesSchema.required).toStrictEqual(['provinces']);
  expect(provincesSchema.properties?.provinces?.items?.required).toStrictEqual([
    'code',
    'nameTh',
    'activeSites',
    'totalAreaRai',
  ]);

  const trendsSchema = surveyTrends.responses?.['200']?.content?.['application/json']?.schema!;
  expect(trendsSchema.required).toStrictEqual(['surveyPeriod', 'months']);
  expect(trendsSchema.properties?.months?.items?.properties?.averageCoverPercent?.nullable).toBe(true);

  for (const operation of [summary, siteStatus, provinces, surveyTrends]) {
    expect(operation.responses?.['200']).toBeTruthy();
    expect(operation.responses?.['400']?.content?.['application/json']?.schema?.$ref).toBe(
      '#/components/schemas/ApiErrorEnvelope',
    );
    expect(operation.responses?.['500']?.content?.['application/json']?.schema?.$ref).toBe(
      '#/components/schemas/ApiErrorEnvelope',
    );
  }
});

interface OpenApiDocument {
  paths: Record<string, Partial<Record<'get', OpenApiOperation>>>;
}

interface OpenApiOperation {
  parameters?: Array<{ name: string }>;
  responses?: Record<string, OpenApiResponse>;
}

interface OpenApiResponse {
  content?: Record<string, { schema?: OpenApiSchema }>;
}

interface OpenApiSchema {
  $ref?: string;
  nullable?: boolean;
  required?: string[];
  enum?: string[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
}
