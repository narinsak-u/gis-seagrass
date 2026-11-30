# Step 8 — Analytics Dashboard & Data Export

**Project:** GIS Seagrass Monitoring System  
**Status:** Draft — optional step, not implemented  
**Priority:** Optional  
**Prerequisites:** Steps 1–6 implemented; Step 7 can be developed separately  
**Git prefix:** `step-8:`  
**Scope:** Backend aggregation/read APIs, frontend analytics dashboard, bounded CSV/GeoJSON exports

## 1. Objective

Provide actionable summaries of seagrass monitoring data without requiring users to browse every Site or download entire datasets in the browser. Add server-side aggregation, a responsive dashboard, and explicitly bounded exports while retaining the existing GIS, authorization, and architectural policies.

**Implement Step 8 as two independently verifiable slices:**

- **8A — Analytics Dashboard:** summary, status distribution, Province breakdown, and temporal Survey cover trend.
- **8B — Data Export:** CSV for Sites and Surveys, plus GeoJSON for active Site geometries.

The dashboard is read-only. It does not depend on Step 7 editing being finished; if Step 7 is present, successful writes should invalidate relevant dashboard queries.

## 2. Authoritative existing rules

1. Keep two independent npm apps (`frontend/`, `backend/`), Next.js frontend, NestJS backend, PostgreSQL/PostGIS, Drizzle ORM, and Caddy `/api/*` routing. Do not introduce a monorepo or new proxy.
2. Keep Full Clean Architecture for business features (`domain/`, `application/`, `infrastructure/`, `presentation/`). Query builders belong in Infrastructure. Do not create generic repository frameworks.
3. Active Sites have `deleted_at IS NULL`. Site geometry is MultiPolygon (SRID 4326); Survey geometry is Point (SRID 4326).
4. Ecological Site status is derived from **all Surveys on the Site's latest surveyed_on date** using the existing `deriveSiteStatus` rule. A Site with no Surveys is `no_data`. Do not invent alternate thresholds or persist a status cache.
5. Use Drizzle Query Builder by default; targeted typed SQL expressions are permitted for PostGIS and aggregation. Preserve existing SQL precision and tie semantics.
6. Existing public Site reads and protected Survey history must retain their behavior. Do not change CRUD, RBAC, migrations, source import, area calculation, or existing error envelopes.
7. Keep frontend Axios + Zod + TanStack Query + Zustand conventions. UI state is not a duplicate copy of server aggregates.
8. Continue to serve errors as `{ "error": { "code": "...", "message": "...", "details": {} } }`.

## 3. Scope and requirements

### 8A — Dashboard

| ID | Requirement |
| --- | --- |
| S8-01 | Add a dedicated `/dashboard` frontend route, reachable from existing navigation, without disrupting the `/` map. |
| S8-02 | Show aggregate counts for active Sites, Surveys attached to active Sites, and total active Site area (`area_rai`). Label units explicitly. |
| S8-03 | Show distribution of the five existing Site statuses: `very_good`, `good`, `fair`, `poor`, `no_data`; category counts must sum to active Sites under the selected Province filter. |
| S8-04 | Show per-Province active Site counts and total active Site area, ordered deterministically by Province code; preserve `name_th` labels. |
| S8-05 | Show monthly Survey cover trends using Survey rows associated with active Sites. Display aggregation method (mean Survey cover per month), sample count, and period; never label it as latest Site status. |
| S8-06 | Support optional Province filter and inclusive Survey date range (`YYYY-MM-DD`) with clear semantics. Dates filter Survey-based metrics/trends; they **must not silently redefine the authoritative current Site status**. |
| S8-07 | Handle loading, empty, validation failure, server error, retry, and responsive layouts (including 375px). Use accessible table/chart descriptions. |

**Filter semantic decision (proposed):** A Province filter applies to all four dashboard sections. A date range applies to Survey counts and temporal trends only, while Site counts, area, Province breakdown, and **current** Site-status distribution remain all-time/current. The UI must label these scopes separately. If a single universally applied date filter is desired, define a distinct *historical-as-of* Site-status metric in a later spec rather than accidentally changing existing status behavior.

**Aggregation precision:** Keep database numerics exact until response mapping; return JSON numbers only after explicit conversion and documented rounding. Do not double-count Sites through Survey joins, or Surveys through species joins. Total area is sum of stored Site area, not geometric union; label it “Sum of Site areas” because polygons may overlap.

### 8B — Exports

| ID | Requirement |
| --- | --- |
| S8-08 | CSV export of active Sites: `code,name,province_code,area_rai,version,siteStatus`. No geometry in CSV. |
| S8-09 | CSV export of Surveys for active Sites: `site_code,survey_id,surveyed_on,cover_percent,lon,lat,species`. Define stable species join delimiter and null representation. |
| S8-10 | GeoJSON export of active Sites as a valid `FeatureCollection`, preserving existing CRS/coordinate order and public Site summary fields. |
| S8-11 | Apply documented Province/date filters and enforce server-side export bounds. Do not export an unbounded nationwide geometry dataset by default. |
| S8-12 | Return correct `Content-Type`, `Content-Disposition`, safe filenames, and consistent error responses. Prevent CSV formula injection and spreadsheet interpretation of untrusted fields. |
| S8-13 | Export generation happens on backend. Frontend uses authenticated/authorized Axios download flow where required, Blob URL cleanup, and visible progress/error state (no fabricated progress percentage). |

**Proposed export limits:** CSV maximum 10,000 rows per request; GeoJSON requires a validated BBOX and is limited to 2,000 Sites per request. Reject overflow with a documented `EXPORT_LIMIT_EXCEEDED` error (e.g. HTTP 413). The query should detect overflow before serializing the body; never silently truncate. These caps are draft decisions and should be calibrated with realistic seed data and endpoint performance tests.

**Security:** Decide explicitly whether aggregate dashboard and each export are public or require a viewer/editor/admin account. **Recommended default:** dashboard aggregate summaries public (no person-level fields), Site CSV/GeoJSON public only if limited to fields already exposed by public Site endpoints, Survey CSV protected for active viewer/editor/admin. Never export `created_by`, `updated_by`, passwords, photo keys, JWTs, or deleted Site records by accident. Server RBAC remains authoritative; hiding a frontend button is insufficient.

## 4. Proposed API contracts

All paths below are backend-relative; browsers call them via existing `/api/*` Caddy gateway.

| Method/path | Purpose | Access (proposed) |
| --- | --- | --- |
| `GET /dashboard/summary?province=&from=&to=` | Active Site count/area and date-scoped Survey count | Public |
| `GET /dashboard/site-status?province=` | Current Site status counts | Public |
| `GET /dashboard/provinces` | Per-Province active Site count/area | Public |
| `GET /dashboard/survey-trends?province=&from=&to=` | Monthly average cover and sample count | Public |
| `GET /exports/sites.csv?province=` | Bounded active Site CSV | Public |
| `GET /exports/surveys.csv?province=&from=&to=` | Bounded Survey CSV | Authenticated viewer/editor/admin |
| `GET /exports/sites.geojson?bbox=&province=` | BBOX-bounded Site GeoJSON export | Public |

Example response formats (draft; final schema must be locked before implementation):

```json
{
  "activeSites": 120,
  "totalAreaRai": 3500.25,
  "surveyCount": 510,
  "surveyPeriod": { "from": "2026-01-01", "to": "2026-12-31" }
}
```

```json
{
  "statuses": [
    { "status": "very_good", "count": 10 },
    { "status": "good", "count": 20 },
    { "status": "fair", "count": 30 },
    { "status": "poor", "count": 15 },
    { "status": "no_data", "count": 45 }
  ]
}
```

```json
{
  "months": [
    { "month": "2026-01", "averageCoverPercent": 41.25, "surveyCount": 18 }
  ]
}
```

**Validation:** Query DTOs accept known fields only, enforce Province code format, strict calendar dates, `from <= to`, and validated WGS84 BBOX values. Month bins use the `surveyed_on` DATE column, not `created_at`. Define inclusive endpoints and explicitly document omitted date defaults before implementation (preferred: a bounded last-12-calendar-month trend, ending at the current month in Asia/Bangkok). Do not allow users to force expensive all-history trend scans without an approved bound.

## 5. Backend architecture

```text
backend/src/
├── dashboard/
│   ├── domain/                   # only if genuinely needed
│   ├── application/
│   │   ├── dashboard-queries.ts
│   │   └── dashboard-read.repository.ts
│   ├── infrastructure/
│   │   └── drizzle-dashboard-read.repository.ts
│   ├── presentation/
│   │   ├── dashboard.controller.ts
│   │   └── dashboard.dto.ts
│   └── dashboard.module.ts
└── exports/
    ├── application/
    │   ├── export-queries.ts
    │   └── export-read.repository.ts
    ├── infrastructure/
    │   └── drizzle-export-read.repository.ts
    ├── presentation/
    │   └── exports.controller.ts
    └── exports.module.ts
```

- The structure is illustrative; avoid empty layers, speculative interfaces, or one class per endpoint.
- Aggregation functions should live in Infrastructure queries, with clear application-owned result types and thin orchestration at Application level.
- Reuse the **existing Site status rules**; do not copy thresholds into SQL strings. If status aggregation runs in SQL for scale, prove exact equivalence to the existing rule for tied latest-date surveys, null/no-data, and every threshold boundary.
- For initial scale, one bounded aggregate query that returns cover arrays for each Site then applies existing `deriveSiteStatus` may be acceptable; benchmark memory and query behavior before choosing a more complex SQL classification.
- Export streaming is optional only if row and response-size limits are proven safe; otherwise implement actual backpressure-aware streaming. Avoid building unlimited arrays in memory.
- Index changes and new materialized views are **out of scope** unless a measured query plan establishes the need and they are separately approved.

## 6. Frontend architecture and UX

```text
frontend/src/
├── app/dashboard/page.tsx
├── features/dashboard/
│   ├── api.ts
│   ├── schema.ts
│   ├── queries.ts
│   └── components/
│       ├── DashboardSummary.tsx
│       ├── SiteStatusChart.tsx
│       ├── ProvinceStats.tsx
│       └── SurveyTrendChart.tsx
└── features/exports/
    ├── api.ts
    └── components/ExportActions.tsx
```

- Use Axios for requests, Zod for response validation, TanStack Query for cached statistics, and local state/URL search params for active filters. Avoid adding another global store for static dashboard queries.
- Suggested chart library: Recharts, after checking React/Next compatibility; a small accessible HTML table is a valid simpler alternative for Province statistics.
- Always show what date range and Province were used, as well as count/sample size. Charts should have accessible labels and a textual/table equivalent.
- Provide Download actions with clear file type, scope, and limits. If the backend responds with 401, honor existing memory-only auth behavior without losing public dashboard state.
- If Step 7 edits exist, invalidate dashboard and export-related Query keys after mutations. Otherwise Step 8 works independently of Step 7.
- Do not move existing map/table browsing from `/`; the dashboard is an additional route.

## 7. Suggested implementation tickets

1. **Ticket 01 — Contract & metric semantics:** Agree counting rules, filters, accessibility, privacy, result DTOs, export limits and 8A/8B split; capture query fixtures and baseline tests.
2. **Ticket 02 — Dashboard read API:** Implement summary, status breakdown, Province aggregates and monthly trend with Drizzle/PostGIS integration tests.
3. **Ticket 03 — Dashboard UI:** Build `/dashboard`, filters, cards, charts/tables, error/empty states and query tests.
4. **Ticket 04 — CSV exports:** Add bounded Site/Survey CSV output, escaping, access control and tests.
5. **Ticket 05 — GeoJSON export:** Implement required-BBOX export, size limits, deterministic output and tests.
6. **Ticket 06 — End-to-end verification & docs:** Verify analytics arithmetic, filters, exports, accessibility, regression and documentation; commit only verified work.

**Stop after Step 8.** No automated reports, scheduled exports, notifications, PDF exports, user-defined analytics, arbitrary SQL builder, BI platform, or production-scale warehouse.

## 8. Verification and acceptance criteria

- [ ] Summary counts use only active Sites; no duplicate counting from joins.
- [ ] Total area equals sum of stored `area_rai`; overlaps are not presented as union area.
- [ ] Status buckets match the existing `deriveSiteStatus` semantics including tied latest Survey dates, no Survey and threshold boundaries.
- [ ] Province counts/areas sum correctly to aggregate active Site totals (where all Provinces included).
- [ ] Monthly trend bins by `surveyed_on`, handles empty months explicitly, and respects inclusive date filters.
- [ ] Public/protected access decisions match finalized contracts; no private Survey columns leak into public/export responses.
- [ ] CSV quoting/UTF-8, embedded delimiters/newlines and spreadsheet formula injection are covered.
- [ ] GeoJSON is valid, includes only active matching Sites, validates BBOX and preserves `[lon,lat]` axis order.
- [ ] Export size/row caps are enforced **before** response serialization; oversized requests fail rather than silently truncate.
- [ ] Frontend validates response shapes, handles errors/retry, shows correct metric/period labels and works at 375px with keyboard access.
- [ ] Existing Step 6 map, authentication, Site/Survey CRUD, imports and Step 9 gateway work unchanged.
- [ ] Backend build, unit and PostGIS integration tests pass using a **disposable** database; frontend lint, typecheck, unit tests, build and isolated Playwright E2E pass.
- [ ] `README.md`, `DESIGN.md`, and `specs/README.md` reflect verified implementation; Step 8 is not marked complete until verified.

## 9. Decisions to confirm before coding

1. **Authorization:** Public aggregation + public bounded Site export + protected Survey CSV (recommended) versus fully protected dashboard/export.
2. **Temporal semantics:** Date filters affect Survey metrics only (recommended) versus creating explicit historical Site-status calculations as additional metrics.
3. **Trend default:** Last 12 calendar months (recommended), and maximum allowed time window; preserve Bangkok-local date definition.
4. **Export limits:** Proposed 10k CSV rows / 2k GeoJSON Features, required BBOX for geometry, and error status on overflow. Benchmark and adjust before confirming.
5. **Delivery order:** 8A dashboard first, then 8B exports (recommended).

## 10. Git and agent workflow

Review the current branch and worktree, `specs/README.md`, prior steps, actual API/schema, and existing tests. Confirm Section 9 before generating tickets. Keep implementation in small verified steps with `step-8:` commits and no unrelated refactor. Prefer the project's `grill-me-with-docs → to-spec → to-tickets → implement-spec → verify` workflow. Never touch persistent development data during integration testing. Report build/test evidence honestly; do not mark draft acceptance items done from code inspection alone.
