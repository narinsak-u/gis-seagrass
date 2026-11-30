# Step 8 — Analytics Dashboard & Data Export

**Project:** GIS Seagrass Monitoring System  
**Status:** Agreed — ready for implementation; implementation not started  
**Priority:** Optional  
**Prerequisites:** Steps 1–7 and 9 implemented and verified  
**Git prefix:** `step-8:`  
**Scope:** Backend aggregation/read APIs, frontend analytics dashboard, bounded CSV/GeoJSON exports

## 1. Objective

Provide actionable summaries of seagrass monitoring data without requiring users to browse every Site or download entire datasets in the browser. Add server-side aggregation, a responsive dashboard, and explicitly bounded exports while retaining the existing GIS, authorization, and architectural policies.

**Implement Step 8 as two independently verifiable slices:**

- **8A — Analytics Dashboard:** summary, status distribution, Province breakdown, and temporal Survey cover trend (delivered and verified first).
- **8B — Data Export:** CSV for Sites and Surveys, plus GeoJSON for active Site geometries (delivered and verified second).

The dashboard is read-only. Step 7 Site and Survey mutations are already implemented and must invalidate `["dashboard"]` TanStack Query caches on success. Existing Step 9 Caddy gateway and Playwright E2E flows must remain green.

## 2. Authoritative existing rules

1. Keep two independent npm apps (`frontend/`, `backend/`), Next.js frontend, NestJS backend, PostgreSQL/PostGIS, Drizzle ORM, and Caddy `/api/*` routing. Do not introduce a monorepo or new proxy.
2. Keep Full Clean Architecture for business features (`domain/`, `application/`, `infrastructure/`, `presentation/`) per [ADR-0002](../docs/adr/0002-flat-clean-architecture-naming.md). Query builders belong in Infrastructure. Do not create generic repository frameworks.
3. Active Sites have `deleted_at IS NULL`. Site geometry is MultiPolygon (SRID 4326); Survey geometry is Point (SRID 4326).
4. Ecological Site status is derived from **all Surveys on the Site's latest surveyed_on date** using the existing `deriveSiteStatus` rule. A Site with no Surveys is `no_data`. Do not invent alternate thresholds or persist a status cache.
5. Use Drizzle Query Builder by default per [ADR-0003](../docs/adr/0003-drizzle-first-query-policy.md); targeted parameterized `sql<T>` expressions are permitted for PostGIS and aggregation. Preserve existing SQL precision and tie semantics.
6. Existing public Site reads and protected Survey history must retain their behavior. Do not change CRUD, RBAC, migrations, source import, area calculation, or existing error envelopes.
7. Keep frontend Axios + Zod + TanStack Query + Zustand conventions per [ADR-0004](../docs/adr/0004-frontend-transport-and-state-ownership.md). UI state is not a duplicate copy of server aggregates.
8. Continue to serve errors as `{ "error": { "code": "...", "message": "...", "details": {} } }`.

## 3. Scope and requirements

### 8A — Dashboard

| ID | Requirement |
| --- | --- |
| S8-01 | Add a dedicated `/dashboard` frontend route, reachable from shared header navigation (`Map` / `Dashboard`), without disrupting the `/` map. |
| S8-02 | Show aggregate counts for active Sites, Surveys attached to active Sites, and total active Site area (`area_rai`). Label units and "Sum of Site areas" explicitly. |
| S8-03 | Show distribution of the five existing Site statuses: `very_good`, `good`, `fair`, `poor`, `no_data`; category counts must sum to active Sites under the selected Province filter. |
| S8-04 | Show per-Province active Site counts and total active Site area, ordered deterministically by Province code ascending; preserve `nameTh` labels and include 0-Site Provinces. |
| S8-05 | Show Monthly cover trend using Survey rows associated with active Sites. Display aggregation method (mean Survey cover per calendar month), sample count, and `surveyPeriod`; never label it as Site status. |
| S8-06 | Support optional Province filter and inclusive Survey date range (`YYYY-MM-DD`) with clear semantics. Dates filter Survey-based metrics/trends only; they **must not silently redefine the authoritative current Site status**. |
| S8-07 | Handle loading, empty, validation failure, server error, retry, and responsive layouts (including 375px). Use accessible chart/table descriptions and textual equivalents. |

**Confirmed filter, date, and aggregation semantics:**
- **Province filter:** Optional 2-digit Province code (`province`) applies to all four dashboard endpoints (`summary`, `site-status`, `provinces`, `survey-trends`). Valid 2-digit non-existent Province codes return `200` with zeroed/empty aggregates (matching `GET /sites`); malformed codes (not 2 digits) return `400 VALIDATION_ERROR`.
- **Temporal filter:** Inclusive `from` and `to` apply **only to Survey metrics** (`surveyCount` in `summary` and monthly `survey-trends`). Active Site count, sum of `area_rai`, Province breakdown, and current **Site status** distribution remain all-time/current and must be labeled separately from the selected Survey period in the UI.
- **Shared date validation & default:** `/dashboard/summary` and `/dashboard/survey-trends` share one date-range validator: supply either **both** `from` and `to` or **neither** (half-specified ranges return `400 VALIDATION_ERROR`). Dates must be strict `YYYY-MM-DD` calendar dates with `from <= to` and span at most **120 calendar months (10 years)**. When both are omitted, default to the **last 12 calendar months** ending at the current `Asia/Bangkok` month (inclusive start on day `01`, inclusive end on the last day of the current month).
- **Empty months:** `/dashboard/survey-trends` returns a **continuous zero-filled monthly series** covering every calendar month in `[from, to]`, using `{ month, averageCoverPercent: null, surveyCount: 0 }` for months without Surveys.
- **Province breakdown completeness:** `/dashboard/provinces` returns all reference Provinces (including 0-Site Provinces with `activeSites: 0, totalAreaRai: 0`, ordered by `code ASC`), filtered to the single matching row when `?province=` is supplied. Unfiltered `/dashboard/provinces` populates the frontend Province filter dropdown.
- **Aggregation precision:** Keep database numerics exact until response mapping; round `totalAreaRai` and `averageCoverPercent` to 2 decimal places as JSON numbers (`null` for `averageCoverPercent` when `surveyCount === 0`). Do not double-count Sites through Survey joins or Surveys through species joins. Total area is the sum of stored `area_rai`, not geometric union; label it "Sum of Site areas" because Sites may overlap.

### 8B — Exports

| ID | Requirement |
| --- | --- |
| S8-08 | CSV export of active Sites: `code,name,province_code,area_rai,version,siteStatus`, ordered `code ASC`. No geometry in CSV. |
| S8-09 | CSV export of Surveys for active Sites: `site_code,survey_id,surveyed_on,cover_percent,lon,lat,species`, ordered `surveyed_on DESC, id DESC`. Sorted species codes joined with `|` (`""` when empty). |
| S8-10 | GeoJSON export of active Sites as a valid WGS84 `FeatureCollection`, preserving `[lon, lat]` coordinate order, `PublicSiteSummary` properties, and `code ASC` ordering. |
| S8-11 | Apply documented Province/date/BBOX filters and enforce server-side export bounds. Require at least one of `bbox` or `province` on GeoJSON export. |
| S8-12 | Return correct `Content-Type`, `Content-Disposition` with safe ASCII filenames, RFC 4180 quoting, UTF-8 BOM + `\r\n`, and consistent error responses. Neutralize spreadsheet formula injection on text columns only. |
| S8-13 | Export generation happens on backend. Frontend uses authenticated/authorized Axios blob download flow, JSON error-blob parsing, `URL.revokeObjectURL` cleanup, and visible pending/error state (no fabricated progress percentage). |

**Confirmed export rules and bounds:**
- **Row/feature caps & overflow:** `sites.csv` and `surveys.csv` are limited to **10,000 rows** per request; `sites.geojson` is limited to **2,000 Sites** per request. Detect overflow **before** serializing the response using a `LIMIT N + 1` query; reject overflow with **HTTP `413`**, error code **`EXPORT_LIMIT_EXCEEDED`**, and `{ limit }` in `error.details`. Never silently truncate.
- **Surveys CSV date default:** Omitting both `from` and `to` on `GET /exports/surveys.csv` exports **all matching active-Site Surveys** up to the 10,000-row cap. Half-specified ranges (`from` without `to`, or `to` without `from`) and `from > to` are rejected with `400 VALIDATION_ERROR`.
- **GeoJSON spatial scope:** `GET /exports/sites.geojson` requires **at least one of `bbox` or `province`** (reject unscoped requests with `400 VALIDATION_ERROR`; invalid `bbox` returns `400 INVALID_BBOX`).
- **CSV encoding & formula safety:** `Content-Type: text/csv; charset=utf-8`, UTF-8 BOM (`\uFEFF`), `\r\n` line endings, RFC 4180 quoting, and `Content-Disposition: attachment; filename="..."`. Prepend `'` to values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` on **text columns only** (`code`, `name`, `site_code`, `species`); leave numeric columns (`area_rai`, `version`, `survey_id`, `cover_percent`, `lon`, `lat`) unprefixed so negative coordinates remain valid numbers.
- **Security:** Dashboard aggregates (`/dashboard/*`), `sites.csv`, and `sites.geojson` are **public**; `surveys.csv` requires an active **`viewer`, `editor`, or `admin`**. Never export `created_by`, `updated_by`, `password_hash`, `photo_key`, `note`, JWTs, or Soft-deleted Sites. Server RBAC remains authoritative.

## 4. Locked API contracts

All paths below are backend-relative; browsers call them via the existing `/api/*` Caddy gateway.

| Method/path | Purpose | Access |
| --- | --- | --- |
| `GET /dashboard/summary?province=&from=&to=` | Active Site count/area and date-scoped Survey count | Public |
| `GET /dashboard/site-status?province=` | Current Site status counts (all 5 canonical buckets) | Public |
| `GET /dashboard/provinces?province=` | Per-Province active Site count/area (including 0-Site Provinces) | Public |
| `GET /dashboard/survey-trends?province=&from=&to=` | Continuous zero-filled monthly mean cover and sample count | Public |
| `GET /exports/sites.csv?province=` | Bounded active Site CSV (max 10,000 rows) | Public |
| `GET /exports/surveys.csv?province=&from=&to=` | Bounded Survey CSV (max 10,000 rows) | Authenticated `viewer` / `editor` / `admin` |
| `GET /exports/sites.geojson?bbox=&province=` | Scoped (`bbox` and/or `province`) Site GeoJSON (max 2,000 Sites) | Public |

Locked JSON response formats (consistent `camelCase` across all dashboard endpoints):

`GET /dashboard/summary?province=&from=&to=`
```json
{
  "activeSites": 120,
  "totalAreaRai": 3500.25,
  "surveyCount": 510,
  "surveyPeriod": { "from": "2025-12-01", "to": "2026-11-30" }
}
```

`GET /dashboard/site-status?province=`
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

`GET /dashboard/provinces?province=`
```json
{
  "provinces": [
    { "code": "81", "nameTh": "กระบี่", "activeSites": 10, "totalAreaRai": 412.5 }
  ]
}
```

`GET /dashboard/survey-trends?province=&from=&to=`
```json
{
  "surveyPeriod": { "from": "2025-12-01", "to": "2026-11-30" },
  "months": [
    { "month": "2025-12", "averageCoverPercent": 41.25, "surveyCount": 18 },
    { "month": "2026-01", "averageCoverPercent": null, "surveyCount": 0 }
  ]
}
```

**Validation:** Query DTOs accept known fields only (whitelisting `ValidationPipe`, rejecting unknown params/formats with `400 VALIDATION_ERROR`). Enforce 2-digit Province code (`/^\d{2}$/`), strict `YYYY-MM-DD` calendar dates, `from <= to`, max 120-month dashboard span, and validated WGS84 BBOX values (`400 INVALID_BBOX`). Month bins use the `surveyed_on` `DATE` column, not `created_at`.

## 5. Backend architecture

```text
backend/src/
├── dashboard/
│   ├── application/
│   │   ├── dashboard-queries.ts
│   │   ├── dashboard-read.repository.ts
│   │   └── date-range.ts
│   ├── infrastructure/
│   │   └── drizzle-dashboard-read.repository.ts
│   ├── presentation/
│   │   ├── dashboard.controller.ts
│   │   ├── dashboard.dto.ts
│   │   └── dashboard.openapi.ts
│   └── dashboard.module.ts
└── exports/
    ├── application/
    │   ├── export-queries.ts
    │   ├── export-read.repository.ts
    │   └── csv-serializer.ts
    ├── infrastructure/
    │   └── drizzle-export-read.repository.ts
    ├── presentation/
    │   ├── exports.controller.ts
    │   ├── exports.dto.ts
    │   └── exports.openapi.ts
    └── exports.module.ts
```

- Follow ADR-0002 flat Clean Architecture naming; avoid empty layers or speculative abstractions.
- Map `EXPORT_LIMIT_EXCEEDED` → HTTP `413` in `backend/src/platform/errors/error.filter.ts`.
- Reuse `deriveSiteStatus` (and `queryLatestCoverPercentages` or equivalent bounded aggregate) rather than duplicating status thresholds in SQL strings.
- Register `DashboardModule` and `ExportsModule` in `AppModule` with Swagger OpenAPI definitions.
- Export serialization happens from bounded (`<= 10,000` CSV / `<= 2,000` GeoJSON) query results checked via `LIMIT N + 1` before serializing.
- Index changes and materialized views remain out of scope unless a measured query plan establishes a need.

## 6. Frontend architecture and UX

```text
frontend/src/
├── app/dashboard/page.tsx
├── features/dashboard/
│   ├── api.ts
│   ├── schema.ts
│   ├── hooks/
│   │   └── dashboard-query.ts
│   └── components/
│       ├── DashboardWorkspace.tsx
│       ├── DashboardSummary.tsx
│       ├── SiteStatusChart.tsx
│       ├── ProvinceStats.tsx
│       └── SurveyTrendChart.tsx
└── features/exports/
    ├── api.ts
    └── components/
        └── ExportActions.tsx
```

- Lift `AuthProvider` into `frontend/src/app/layout.tsx` and add shared **Map** (`/`) and **Dashboard** (`/dashboard`) navigation links in the header so memory-only Zustand auth state persists across routes.
- Use Axios (`src/lib/api.ts`) for requests, Zod for response validation, TanStack Query for cached statistics, and URL search params (`province`, `from`, `to`) + local state for `/dashboard` filters. Do not add a global store for static dashboard queries.
- Use lightweight custom accessible SVG charts + HTML tables (no external charting library): horizontal bar breakdown for Site status, responsive SVG line/point chart for Monthly cover trend (explicit gaps for `null` months + accessible textual/table summary), and an HTML table for Province statistics.
- Always show the active `province` and `surveyPeriod` (`from..to`), sample count (`surveyCount`), and explicit labels distinguishing current Site metrics ("Sum of Site areas", current Site status) from date-filtered Survey metrics.
- Place all three export controls (`Sites CSV`, `Surveys CSV`, `Sites GeoJSON`) in `ExportActions` on `/dashboard`:
  - `Surveys CSV` prompts/requires sign-in (`AuthControls` / `401` handled via `handleUnauthorized` without losing public dashboard state).
  - `Sites GeoJSON` is enabled when a `province` is selected and disabled with clear inline guidance when "All Provinces" is active.
  - Shared Axios blob download helper parses JSON error blobs (surfacing `413 EXPORT_LIMIT_EXCEEDED`, `401`, `400`, etc.) and always revokes temporary `Blob` URLs (`URL.revokeObjectURL`).
- Invalidate `["dashboard"]` TanStack Query keys after Step 7 Site and Survey mutations (`SitesWorkspace`, `SiteCreateControl`, `SiteDetailPanel`, `SurveyHistorySection`).
- Keep `/` map/table browsing intact; `/dashboard` is an additional route usable at 375 px with keyboard access.

## 7. Implementation tickets

Tracked in `.scratch/step-8-dashboard-export/issues/`:

1. **Ticket 01 (`01-dashboard-read-api.md`)** — Backend 8A: `dashboard` module, shared DTO/date/province validation, 4 read endpoints, Swagger schemas, unit + disposable PostGIS integration tests.
2. **Ticket 02 (`02-dashboard-ui-and-navigation.md`)** — Frontend 8A: shared header navigation + `AuthProvider` in `layout.tsx`, `/dashboard` route, URL-synced filters, summary cards, custom SVG charts & Province table, Step 7 mutation invalidation, responsive/a11y, unit tests.
3. **Ticket 03 (`03-csv-exports-backend.md`)** — Backend 8B (CSV): `exports` module, `413 EXPORT_LIMIT_EXCEEDED` mapping, `sites.csv` (public) & `surveys.csv` (protected), UTF-8 BOM, `\r\n`, text-only formula neutralization, `limit + 1` cap check (10k), unit + integration tests.
4. **Ticket 04 (`04-geojson-export-backend.md`)** — Backend 8B (GeoJSON): `sites.geojson` requiring `bbox` or `province`, valid `FeatureCollection`, `[lon, lat]` order, `limit + 1` cap check (2k), unit + integration tests.
5. **Ticket 05 (`05-export-ui-and-download-flow.md`)** — Frontend 8B: Axios blob download helper with JSON error-blob parsing and `URL.revokeObjectURL`, `ExportActions` on `/dashboard`, auth/`401`/`413` handling, unit tests.
6. **Ticket 06 (`06-e2e-verification-and-docs.md`)** — End-to-end verification & docs: isolated Playwright E2E for 8A + 8B + Step 7 refresh + Step 9 gateway regression, full backend/frontend test/build/lint gates, update `README.md`, `DESIGN.md`, and `specs/README.md`.

**Stop after Step 8.** No automated reports, scheduled exports, notifications, PDF exports, user-defined analytics, arbitrary SQL builder, BI platform, or production-scale warehouse.

## 8. Verification and acceptance criteria

- [ ] Summary counts use only active Sites; no duplicate counting from joins.
- [ ] Total area equals sum of stored `area_rai`; overlaps are not presented as union area and UI labels it "Sum of Site areas".
- [ ] Status buckets match the existing `deriveSiteStatus` semantics including tied latest Survey dates, no Survey, and threshold boundaries, and always return all 5 statuses.
- [ ] Province counts/areas include all reference Provinces (including 0-Site Provinces), match `code ASC` ordering, and sum to aggregate active Site totals when unfiltered.
- [ ] Monthly trend bins by `surveyed_on`, respects shared `from`/`to` defaults (12 months Asia/Bangkok) and 120-month cap, and zero-fills empty months (`averageCoverPercent: null, surveyCount: 0`).
- [ ] Public/protected access matches finalized contracts (`surveys.csv` requires `viewer`/`editor`/`admin`); no private Survey or audit columns leak into public/export responses.
- [ ] CSV quoting/UTF-8 BOM/`\r\n`, embedded delimiters/newlines, `|`-joined species, and text-only formula injection neutralization are covered.
- [ ] GeoJSON is valid, includes only active matching Sites ordered by `code ASC`, requires `bbox` or `province`, validates BBOX, and preserves `[lon, lat]` axis order.
- [ ] Export size/row caps (10,000 CSV / 2,000 GeoJSON) are enforced **before** response serialization via `limit + 1` returning HTTP `413` `EXPORT_LIMIT_EXCEEDED`.
- [ ] Frontend validates response shapes with Zod, persists auth across `/` ↔ `/dashboard`, handles loading/empty/errors/retry/401/413, updates on Step 7 mutations, and works at 375px with keyboard access.
- [ ] Existing Step 6 map, Step 7 editing, authentication, Site/Survey CRUD, imports, and Step 9 gateway work unchanged.
- [ ] Backend build, unit, and PostGIS integration tests pass using a **disposable** database; frontend lint, typecheck, unit tests, build, and isolated Playwright E2E pass.
- [ ] `README.md`, `DESIGN.md`, and `specs/README.md` reflect verified implementation; Step 8 is not marked complete until verified.

## 9. Confirmed decisions

1. **Authorization:** Public `/dashboard/*`, `/exports/sites.csv`, and `/exports/sites.geojson`; authenticated (`viewer`/`editor`/`admin`) `/exports/surveys.csv`.
2. **Temporal semantics:** `from`/`to` filter Survey metrics only (`surveyCount` and `survey-trends`); Site counts, area, Province breakdown, and current **Site status** remain all-time/current.
3. **Trend default & window:** Shared `from`/`to` validation (both or neither), default last 12 calendar months in `Asia/Bangkok`, max **120 calendar months (10 years)**, continuous zero-filled monthly series (`averageCoverPercent: null, surveyCount: 0`).
4. **Province breakdown & casing:** Consistent `camelCase` JSON across `/dashboard/*`; `/dashboard/provinces?province=` includes 0-Site Provinces and powers the Province dropdown; valid 2-digit unknown Province codes return `200` zeroed aggregates.
5. **Export contracts & limits:** 10,000 CSV rows (`sites.csv` public; `surveys.csv` protected with all-history default when dates omitted and sorted `|`-joined species); 2,000 GeoJSON Features requiring `bbox` or `province`; `limit + 1` pre-serialization check returning `413 EXPORT_LIMIT_EXCEEDED` (`{ limit }`).
6. **Frontend UX:** Custom accessible SVG charts + HTML tables; `AuthProvider` lifted to `layout.tsx` with Map/Dashboard header links; URL-synced filters; all export buttons on `/dashboard`; Step 7 mutation invalidation of `["dashboard"]`.
7. **Delivery order:** 8A dashboard first, then 8B exports.
8. **Domain docs:** `GLOSSARY.md` updated with **Province** and **Monthly cover trend**; no new ADR; Step 8 bounds/semantics documented in `DESIGN.md` once verified.

## 10. Git and agent workflow

Check the current branch and worktree before coding. Implement in small verified steps with `step-8:` commits and no unrelated refactoring. Never touch persistent development data during integration testing. Report build/test evidence honestly; do not mark acceptance criteria done from code inspection alone.
