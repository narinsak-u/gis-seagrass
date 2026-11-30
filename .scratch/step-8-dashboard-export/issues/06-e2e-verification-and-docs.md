# 06: End-to-End Verification & Docs

**What to build:** Add isolated Playwright E2E coverage for Step 8 (8A analytics, filters, 375 px/keyboard accessibility, Step 7 mutation → dashboard refresh, 8B CSV/GeoJSON downloads across roles, `401`/`413` handling, and Step 9 gateway regression), run full backend/frontend verification suites against disposable PostGIS, and update `README.md`, `DESIGN.md`, and `specs/README.md` only for verified work.

**Blocked by:** 02: Dashboard UI & Navigation (8A Frontend); 05: Export UI & Download Flow (8B Frontend).

**Status:** resolved

- [x] Isolated Playwright E2E verifies `/dashboard` summary, status counts, Province breakdown, Monthly cover trend, URL-synced filters, empty/error states, 375 px layout, and keyboard navigation through the Caddy `/api/*` gateway.
- [x] Isolated Playwright E2E verifies `Sites CSV` (public), `Sites GeoJSON` (Province-scoped), and `Surveys CSV` (anonymous blocked/prompted, `viewer` + `admin` download succeeds with expected headers/content), plus Step 7 Site/Survey mutation refreshing `/dashboard` metrics.
- [x] Full backend build, typecheck, unit, and disposable PostGIS integration suites (`IMPORT_TEST_DATABASE_URL`) pass without touching persistent dev data.
- [x] Full frontend lint (`oxlint`), TypeScript check, Vitest unit suite, production build, and isolated Playwright E2E (including existing Step 6/7/9 specs) pass.
- [x] `README.md`, `DESIGN.md`, `specs/step-8-dashboard-export.md` checklist, and `specs/README.md` reflect verified Step 8 behavior and evidence; stop after Step 8.

## Answer

Implemented on `step-8/06-e2e-verification-and-docs` (`607b2cf`), merged into `feat/step-8-dashboard-export` (`bcf07bb`), and E2E selectors/tab traversal stabilized in `05bd6d6`. Verified locally across backend build + unit + disposable PostGIS integration (`34/34` files, `114/114` tests), frontend `oxlint` (0 warnings/0 errors), `tsc --noEmit`, `vitest run` (`26/26` files, `167/167` tests), `next build`, and isolated Docker Compose + Caddy + Playwright E2E (`35/35` passing).
