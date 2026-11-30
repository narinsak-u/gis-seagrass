# 03: CSV Exports Backend (8B Backend)

**What to build:** Add the `exports` NestJS module (`application/`, `infrastructure/`, `presentation/`, `exports.module.ts`) implementing bounded CSV exports `GET /exports/sites.csv?province=` (public) and `GET /exports/surveys.csv?province=&from=&to=` (authenticated `viewer`/`editor`/`admin`), plus `EXPORT_LIMIT_EXCEEDED` → HTTP `413` mapping in `error.filter.ts`, Swagger docs, and unit + disposable PostGIS integration tests.

**Blocked by:** 01: Dashboard Read API (8A Backend).

**Status:** resolved

- [x] `backend/src/platform/errors/error.filter.ts` maps `ApplicationError('EXPORT_LIMIT_EXCEEDED', ...)` to HTTP `413` preserving `{ error: { code, message, details } }`.
- [x] `GET /exports/sites.csv?province=` is public, excludes Soft-deleted Sites and private/audit columns, orders by `code ASC`, and outputs `code,name,province_code,area_rai,version,siteStatus` using `deriveSiteStatus`.
- [x] `GET /exports/surveys.csv?province=&from=&to=` requires an active `viewer`, `editor`, or `admin` (`401`/`403` otherwise), exports Surveys for active Sites ordered by `surveyed_on DESC, id DESC`, formats `species` sorted and joined with `|` (`""` when empty), omits private/audit columns (`created_by`, `updated_by`, `photo_key`, `note`), and exports all matching Surveys when both `from` and `to` are omitted (rejecting half-specified dates or `from > to` with `400 VALIDATION_ERROR`).
- [x] Both CSV endpoints enforce the 10,000-row cap via `LIMIT 10001` before serialization (`413 EXPORT_LIMIT_EXCEEDED` with `{ limit: 10000 }`), return `Content-Type: text/csv; charset=utf-8` and safe `Content-Disposition: attachment; filename="..."`, emit UTF-8 BOM + `\r\n` + RFC 4180 quoting, and neutralize formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'` on text columns only (never numeric columns).
- [x] Unit tests (CSV quoting, newlines, UTF-8, formula injection, species joining) and disposable PostGIS integration tests (`IMPORT_TEST_DATABASE_URL`, RBAC, cap overflow) pass.

## Answer

Implemented on `step-8/03-csv-exports-backend` (`a4fbed6`), merged into `feat/step-8-dashboard-export` (`713248a`), and OpenAPI/fixture updates committed in `644aa3f`. Verified with backend unit + disposable PostGIS integration tests (`34/34` files, `114/114` tests passing).
