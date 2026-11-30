Status: ready-for-agent

# Step 8 — Analytics Dashboard & Data Export

## Problem Statement

Users can inspect individual Sites on the map and (when authenticated) browse paginated Survey history per Site, but they cannot view aggregate seagrass status, Province totals, or Monthly cover trends without scanning Sites one by one, nor can they export filtered tabular or spatial subsets safely. Unrestricted exports or naive joins risk double-counting Sites/Surveys, misrepresenting overlapping areas, confusing Monthly cover trends with current Site status, or exhausting memory on large responses.

## Solution

Deliver Step 8 in two verified slices following the existing architecture: first **8A (Analytics Dashboard)** with four public Drizzle/PostGIS read endpoints and a responsive `/dashboard` route using custom accessible SVG charts and HTML tables; second **8B (Data Export)** with bounded CSV (public Sites, protected Surveys) and scoped GeoJSON (public Sites) downloads enforced before serialization. Keep the existing `/` map experience intact, persist memory-only auth across routes, and refresh dashboard queries after Step 7 writes.

## User Stories

1. As an anonymous visitor, I want to open `/dashboard` from the header navigation and return to `/` without losing the map workspace, so that I can move between map exploration and aggregate summaries effortlessly.
2. As a signed-in user, I want my memory-only session preserved when navigating between `/` and `/dashboard`, so that I do not have to sign in again when switching views.
3. As a visitor on `/dashboard`, I want to see active Site count, Sum of Site areas (`area_rai`), current Site status distribution across all five statuses, per-Province totals (including Provinces with zero active Sites), and Monthly cover trend with sample counts, so that I can understand monitoring status at a glance.
4. As a visitor, I want clear visual separation between current Site metrics and date-filtered Survey metrics, so that selecting a historical date range does not mislead me into thinking Site status is historical.
5. As a visitor, I want to filter the dashboard by Province and an inclusive Survey date range (`from`/`to`) persisted in the URL, so that I can reload or share a filtered view.
6. As a visitor, I want empty calendar months shown explicitly in the Monthly cover trend, invalid/half-specified date ranges rejected clearly, and loading/empty/error/retry states handled gracefully, so that trends are never misread.
7. As a visitor, I want to download bounded CSV or Province-scoped GeoJSON of active Sites without exposing private Survey or audit fields, so that I can use public Site data offline.
8. As an authenticated viewer, editor, or admin, I want to download bounded CSV of Surveys matching the active Province and date filters, while anonymous callers receive `401` and are prompted to sign in without losing public dashboard state.
9. As any caller requesting an export exceeding server row or feature caps, I want an explicit `413 EXPORT_LIMIT_EXCEEDED` error surfaced cleanly instead of silent truncation, so that I never mistake partial output for a complete export.
10. As an admin who creates, edits, or retires a Site or Survey on `/`, I want dashboard analytics invalidated automatically, so that navigating to `/dashboard` shows up-to-date counts and statuses.
11. As a keyboard or 375 px mobile user, I want dashboard filters, charts/table equivalents, and export actions fully usable and accessible, so that small screens and assistive technologies receive equal information.

## Implementation Decisions

- **Delivery order:** Implement and verify **8A (Dashboard)** before **8B (Exports)**, committing verified units with the `step-8:` prefix.
- **Backend Clean Architecture & query policy:** Add `dashboard/` and `exports/` modules under `backend/src/` following ADR-0002 flat layers (`application/`, `infrastructure/`, `presentation/`, and `domain/` only if needed) and ADR-0003 Drizzle-first query builder with parameterized `sql<T>` expressions. Keep existing CRUD, RBAC, migrations, indexes, and error envelopes unchanged; map `EXPORT_LIMIT_EXCEEDED` → HTTP `413` in `platform/errors/error.filter.ts`.
- **Authorization:** `/dashboard/*`, `/exports/sites.csv`, and `/exports/sites.geojson` are public. `/exports/surveys.csv` requires an active `viewer`, `editor`, or `admin` via `AuthGuard` and `@Roles`. Never expose `created_by`, `updated_by`, `password_hash`, `photo_key`, `note`, JWTs, or Soft-deleted Sites.
- **Metric & filter semantics:**
  - `province` (strict 2-digit code `/^\d{2}$/`) filters all four dashboard endpoints and all three exports; valid 2-digit unknown codes return `200` with zeroed/empty aggregates (matching `GET /sites`).
  - `from` and `to` filter Survey metrics only (`surveyCount` in `summary`, `survey-trends`, and `surveys.csv`); active Site counts, sum of `area_rai`, Province breakdown, and current Site status remain all-time/current.
  - `/dashboard/summary` and `/dashboard/survey-trends` share one date validator: both `from` and `to` or neither (half-specified → `400 VALIDATION_ERROR`), strict `YYYY-MM-DD`, `from <= to`, max **120 calendar months**, defaulting to the last **12 calendar months** in `Asia/Bangkok`. Both responses include `surveyPeriod: { from, to }`.
  - `/dashboard/survey-trends` returns a continuous zero-filled monthly series (`averageCoverPercent: null, surveyCount: 0` for empty months).
  - `/dashboard/provinces` returns all reference Provinces (including 0-Site Provinces) ordered by `code ASC` and accepts optional `?province=`.
  - All `/dashboard/*` responses use consistent `camelCase` (`code`, `nameTh`, `activeSites`, `totalAreaRai`, `surveyCount`, `averageCoverPercent`, `surveyPeriod`); round `totalAreaRai` and `averageCoverPercent` to 2 decimal places (`null` when `surveyCount === 0`). Reuse `deriveSiteStatus` for Site status distribution.
- **Export contracts & caps:**
  - `GET /exports/sites.csv?province=`: `code,name,province_code,area_rai,version,siteStatus`, `code ASC`, cap **10,000 rows**.
  - `GET /exports/surveys.csv?province=&from=&to=`: `site_code,survey_id,surveyed_on,cover_percent,lon,lat,species`, `surveyed_on DESC, id DESC`, sorted `|`-joined species (`""` when empty), omitting both dates exports all matching active-Site Surveys up to **10,000 rows** (half-specified → `400 VALIDATION_ERROR`).
  - CSV uses `Content-Type: text/csv; charset=utf-8`, UTF-8 BOM (`\uFEFF`), `\r\n`, RFC 4180 quoting, safe `Content-Disposition` filename, and formula-prefix neutralization (`'`) on text columns (`code`, `name`, `site_code`, `species`) only—leaving numeric columns unprefixed.
  - `GET /exports/sites.geojson?bbox=&province=`: requires at least one of `bbox` or `province` (`400 VALIDATION_ERROR` if neither; `400 INVALID_BBOX` if invalid), `code ASC`, `[lon, lat]` WGS84 `FeatureCollection` with `PublicSiteSummary`, cap **2,000 Sites**, `Content-Type: application/geo+json; charset=utf-8`.
  - Enforce caps before serialization using `LIMIT N + 1` and throw `ApplicationError('EXPORT_LIMIT_EXCEEDED', ..., { limit })` → HTTP `413`.
- **Frontend transport, state & UI:**
  - Lift `AuthProvider` to `frontend/src/app/layout.tsx`; add shared `Map` (`/`) and `Dashboard` (`/dashboard`) navigation in the header.
  - Use Axios (`src/lib/api.ts`), Zod schemas, TanStack Query (`["dashboard", ...]`), and URL search params for filters. Add a shared Axios blob download helper that parses JSON error blobs and cleans up `URL.revokeObjectURL`.
  - Build custom accessible SVG charts (Site status bars + Monthly cover trend line/point chart with explicit null-month gaps and textual/table equivalents) and HTML Province table—no new charting library.
  - Place all export controls on `/dashboard` (`Sites GeoJSON` enabled when a Province is selected, disabled with clear guidance when "All Provinces" is active). Invalidate `["dashboard"]` on Step 7 Site and Survey mutations.

## Testing Decisions

- **Backend unit specs:** Cover date-range validation/defaults (Asia/Bangkok boundary, half-specified, 120-month cap), continuous month series filling, numeric rounding, CSV escaping/BOM/formula-injection neutralization/species joining, and export cap checks (`limit + 1`).
- **Backend integration specs (disposable PostGIS via `IMPORT_TEST_DATABASE_URL`):** Verify non-double-counting across Survey and species joins, exact `deriveSiteStatus` parity (tied latest dates, `no_data`, threshold boundaries), 0-Site Provinces, `surveyed_on` month binning, GeoJSON BBOX/Province validation and `[lon, lat]` order, RBAC (`401`/`403` on `surveys.csv`), and `413 EXPORT_LIMIT_EXCEEDED` pre-serialization enforcement.
- **Frontend unit specs (Vitest):** Cover Zod schemas, URL filter/query-option builders, `["dashboard"]` invalidation hooks, Axios blob download helper (success + `Blob` cleanup + JSON error-blob extraction for `401`/`413`), and component states (loading, empty, error, retry, disabled GeoJSON without Province).
- **End-to-end Playwright (isolated Compose + Caddy gateway):** Verify `/dashboard` metrics/filters/375px/keyboard, CSV/GeoJSON downloads across anonymous/viewer/admin roles, `401` & `413` recovery, Step 7 mutation → dashboard refresh, and Step 9 gateway regressions.

## Out of Scope

- Automated/scheduled reports, email/webhook notifications, PDF exports, custom user-defined SQL/BI builders, materialized views or new DB indexes (unless proven necessary by a measured query plan), and historical-as-of Site status metrics.

## Further Notes

- Canonical requirements and acceptance checklist: [Step 8 implementation spec](../../specs/step-8-dashboard-export.md).
- Domain vocabulary (`Site`, `Soft-deleted site`, `Survey`, `Site status`, `Province`, `Monthly cover trend`): [GLOSSARY.md](../../GLOSSARY.md).
