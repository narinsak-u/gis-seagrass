# 06: End-to-End Verification & Docs

**What to build:** Add isolated Playwright E2E coverage for Step 8 (8A analytics, filters, 375 px/keyboard accessibility, Step 7 mutation → dashboard refresh, 8B CSV/GeoJSON downloads across roles, `401`/`413` handling, and Step 9 gateway regression), run full backend/frontend verification suites against disposable PostGIS, and update `README.md`, `DESIGN.md`, and `specs/README.md` only for verified work.

**Blocked by:** 02: Dashboard UI & Navigation (8A Frontend); 05: Export UI & Download Flow (8B Frontend).

**Status:** ready-for-agent

- [ ] Isolated Playwright E2E verifies `/dashboard` summary, status counts, Province breakdown, Monthly cover trend, URL-synced filters, empty/error states, 375 px layout, and keyboard navigation through the Caddy `/api/*` gateway.
- [ ] Isolated Playwright E2E verifies `Sites CSV` (public), `Sites GeoJSON` (Province-scoped), and `Surveys CSV` (anonymous blocked/prompted, `viewer` + `admin` download succeeds with expected headers/content), plus Step 7 Site/Survey mutation refreshing `/dashboard` metrics.
- [ ] Full backend build, typecheck, unit, and disposable PostGIS integration suites (`IMPORT_TEST_DATABASE_URL`) pass without touching persistent dev data.
- [ ] Full frontend lint (`oxlint`), TypeScript check, Vitest unit suite, production build, and isolated Playwright E2E (including existing Step 6/7/9 specs) pass.
- [ ] `README.md`, `DESIGN.md`, `specs/step-8-dashboard-export.md` checklist, and `specs/README.md` reflect verified Step 8 behavior and evidence; stop after Step 8.
