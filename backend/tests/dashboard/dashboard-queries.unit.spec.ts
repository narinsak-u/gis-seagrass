import { expect, test } from 'vitest';
import { DashboardQueries } from '../../src/dashboard/application/dashboard-queries';
import type { DashboardReadRepository } from '../../src/dashboard/application/dashboard-read.repository';

function createRepositoryStub(overrides: Partial<DashboardReadRepository> = {}): DashboardReadRepository {
  return {
    summary: async () => ({ activeSites: 0, totalAreaRai: 0, surveyCount: 0 }),
    activeSiteLatestCoverPercentages: async () => [],
    provinces: async () => [],
    surveyTrends: async () => [],
    ...overrides,
  };
}

test('DashboardQueries.summary forwards resolved period and rounds totalAreaRai to 2 decimals', async () => {
  let received: unknown;
  const queries = new DashboardQueries(
    createRepositoryStub({
      summary: async (filters) => {
        received = filters;
        return { activeSites: 4, totalAreaRai: 123.4567, surveyCount: 9 };
      },
    }),
  );

  const result = await queries.summary({ province: '81', from: '2026-01-05', to: '2026-03-20' });
  expect(received).toStrictEqual({ province: '81', from: '2026-01-05', to: '2026-03-20' });
  expect(result).toStrictEqual({
    activeSites: 4,
    totalAreaRai: 123.46,
    surveyCount: 9,
    surveyPeriod: { from: '2026-01-05', to: '2026-03-20' },
  });
});

test('DashboardQueries.siteStatus derives all five canonical status buckets using deriveSiteStatus semantics', async () => {
  const queries = new DashboardQueries(
    createRepositoryStub({
      activeSiteLatestCoverPercentages: async () => [
        [70, 80], // avg 75 -> very_good
        [50],     // avg 50 -> good
        [49.99],  // -> fair
        [25],     // -> fair
        [24.99],  // -> poor
        [0],      // -> poor
        [],       // -> no_data
      ],
    }),
  );

  expect(await queries.siteStatus('81')).toStrictEqual({
    statuses: [
      { status: 'very_good', count: 1 },
      { status: 'good', count: 1 },
      { status: 'fair', count: 2 },
      { status: 'poor', count: 2 },
      { status: 'no_data', count: 1 },
    ],
  });
});

test('DashboardQueries.provinces preserves 0-Site provinces and rounds totalAreaRai', async () => {
  const queries = new DashboardQueries(
    createRepositoryStub({
      provinces: async () => [
        { code: '81', nameTh: 'กระบี่', activeSites: 2, totalAreaRai: 10.125 },
        { code: '82', nameTh: 'พังงา', activeSites: 0, totalAreaRai: 0 },
      ],
    }),
  );

  expect(await queries.provinces()).toStrictEqual({
    provinces: [
      { code: '81', nameTh: 'กระบี่', activeSites: 2, totalAreaRai: 10.13 },
      { code: '82', nameTh: 'พังงา', activeSites: 0, totalAreaRai: 0 },
    ],
  });
});

test('DashboardQueries.surveyTrends returns a continuous zero-filled monthly series and rounds averages', async () => {
  const queries = new DashboardQueries(
    createRepositoryStub({
      surveyTrends: async () => [
        { month: '2025-12', averageCoverPercent: 41.254, surveyCount: 3 },
        { month: '2026-02', averageCoverPercent: 66.6666, surveyCount: 2 },
      ],
    }),
  );

  expect(await queries.surveyTrends({ from: '2025-12-10', to: '2026-03-01' })).toStrictEqual({
    surveyPeriod: { from: '2025-12-10', to: '2026-03-01' },
    months: [
      { month: '2025-12', averageCoverPercent: 41.25, surveyCount: 3 },
      { month: '2026-01', averageCoverPercent: null, surveyCount: 0 },
      { month: '2026-02', averageCoverPercent: 66.67, surveyCount: 2 },
      { month: '2026-03', averageCoverPercent: null, surveyCount: 0 },
    ],
  });
});
