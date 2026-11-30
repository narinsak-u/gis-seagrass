# 01: Dashboard Read API (8A Backend)

**What to build:** Add the `dashboard` NestJS module (`application/`, `infrastructure/`, `presentation/`, `dashboard.module.ts`) serving the four public aggregation endpoints (`GET /dashboard/summary`, `GET /dashboard/site-status`, `GET /dashboard/provinces`, `GET /dashboard/survey-trends`) with Swagger schemas, Drizzle-first queries, shared date/province validation, and unit + disposable PostGIS integration tests.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `GET /dashboard/summary?province=&from=&to=` returns `{ activeSites, totalAreaRai, surveyCount, surveyPeriod: { from, to } }` for active Sites (`deleted_at IS NULL`) without double-counting Sites or Surveys across joins, rounding `totalAreaRai` to 2 decimal places.
- [ ] `GET /dashboard/site-status?province=` returns all five canonical statuses (`very_good`, `good`, `fair`, `poor`, `no_data`) matching `deriveSiteStatus` semantics (tied latest `surveyed_on`, no-Survey `no_data`, exact boundaries) and summing to active Sites under the Province filter.
- [ ] `GET /dashboard/provinces?province=` returns `{ provinces: [{ code, nameTh, activeSites, totalAreaRai }] }` ordered by `code ASC`, including 0-Site reference Provinces when unfiltered and reconciling with aggregate active Site totals.
- [ ] `GET /dashboard/survey-trends?province=&from=&to=` bins by `surveyed_on` (not `created_at`) and returns `{ surveyPeriod: { from, to }, months: [{ month, averageCoverPercent, surveyCount }] }` as a continuous zero-filled series (`averageCoverPercent: null, surveyCount: 0` for empty months).
- [ ] Shared query validation enforces whitelisted params, strict 2-digit `province` (`/^\d{2}$/`, returning `200` zeroed aggregates for unknown 2-digit codes), strict calendar `from`/`to` (both or neither, `from <= to`, max 120 calendar months, default last 12 `Asia/Bangkok` months).
- [ ] Unit tests and disposable PostGIS integration tests (`IMPORT_TEST_DATABASE_URL`) pass, and Swagger `/docs` exposes all four schemas.
