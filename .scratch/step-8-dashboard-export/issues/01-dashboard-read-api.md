# 01: Dashboard Read API (8A Backend)

**What to build:** Add the `dashboard` NestJS module (`application/`, `infrastructure/`, `presentation/`, `dashboard.module.ts`) serving the four public aggregation endpoints (`GET /dashboard/summary`, `GET /dashboard/site-status`, `GET /dashboard/provinces`, `GET /dashboard/survey-trends`) with Swagger schemas, Drizzle-first queries, shared date/province validation, and unit + disposable PostGIS integration tests.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] `GET /dashboard/summary?province=&from=&to=` returns `{ activeSites, totalAreaRai, surveyCount, surveyPeriod: { from, to } }` for active Sites (`deleted_at IS NULL`) without double-counting Sites or Surveys across joins, rounding `totalAreaRai` to 2 decimal places.
- [x] `GET /dashboard/site-status?province=` returns all five canonical statuses (`very_good`, `good`, `fair`, `poor`, `no_data`) matching `deriveSiteStatus` semantics (tied latest `surveyed_on`, no-Survey `no_data`, exact boundaries) and summing to active Sites under the Province filter.
- [x] `GET /dashboard/provinces?province=` returns `{ provinces: [{ code, nameTh, activeSites, totalAreaRai }] }` ordered by `code ASC`, including 0-Site reference Provinces when unfiltered and reconciling with aggregate active Site totals.
- [x] `GET /dashboard/survey-trends?province=&from=&to=` bins by `surveyed_on` (not `created_at`) and returns `{ surveyPeriod: { from, to }, months: [{ month, averageCoverPercent, surveyCount }] }` as a continuous zero-filled series (`averageCoverPercent: null, surveyCount: 0` for empty months).
- [x] Shared query validation enforces whitelisted params, strict 2-digit `province` (`/^\d{2}$/`, returning `200` zeroed aggregates for unknown 2-digit codes), strict calendar `from`/`to` (both or neither, `from <= to`, max 120 calendar months, default last 12 `Asia/Bangkok` months).
- [x] Unit tests and disposable PostGIS integration tests (`IMPORT_TEST_DATABASE_URL`) pass, and Swagger `/docs` exposes all four schemas.

## Answer

Implemented on `step-8/01-dashboard-read-api` (`0dbbeb3`), merged into `feat/step-8-dashboard-export` (`2d11b2b`), and fixture parameter typing updated in `644aa3f`. Verified with backend unit + disposable PostGIS integration tests (`34/34` files, `114/114` tests passing, including `dashboard.controller.unit.spec.ts`, `dashboard-queries.unit.spec.ts`, `date-range.unit.spec.ts`, `dashboard.controller.integration.spec.ts`, and `dashboard.controller.docs.integration.spec.ts`).
