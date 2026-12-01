# 02: Dashboard UI & Navigation (8A Frontend)

**What to build:** Lift `AuthProvider` into `layout.tsx`, add shared `Map` (`/`) and `Dashboard` (`/dashboard`) header navigation, and build the `/dashboard` workspace (`features/dashboard/`) with URL-synced filters, summary cards, custom accessible SVG Site-status and Monthly cover trend charts, Province table, Step 7 mutation invalidation, and unit tests.

**Blocked by:** 01: Dashboard Read API (8A Backend).

**Status:** resolved

- [x] `AuthProvider` is lifted into `frontend/src/app/layout.tsx` and shared header navigation links `/` (`Map`) and `/dashboard` (`Dashboard`) without resetting memory-only auth across route transitions or disrupting `/`.
- [x] `/dashboard` syncs `province`, `from`, and `to` filters with URL search params, populates the Province dropdown from unfiltered `GET /dashboard/provinces`, validates `from <= to` and paired dates client-side, and renders explicit labels separating current Site metrics ("Sum of Site areas", current **Site status**) from date-scoped Survey metrics (`surveyPeriod`, **Monthly cover trend**).
- [x] Zod schemas validate all four dashboard API responses; TanStack Query manages loading, empty, validation, server error, and retry states without duplicating server state in Zustand.
- [x] Custom accessible SVG charts (Site status distribution + Monthly cover trend with explicit gaps for `null` months and textual/table equivalents) and HTML Province table work cleanly at 375 px with keyboard access and no new charting library dependency.
- [x] Existing Step 7 Site and Survey mutations invalidate `["dashboard"]` TanStack Query keys upon success.
- [x] Focused Vitest tests, `npm --prefix frontend run lint`, TypeScript check, and `npm --prefix frontend run build` pass.

## Answer

Implemented on `step-8/02-dashboard-ui-and-navigation` (`a2a83c3`) and merged into `feat/step-8-dashboard-export` (`3687d95`). Verified with `oxlint` (0 warnings/0 errors), `tsc --noEmit`, `vitest run` (`26/26` files, `167/167` tests after Ticket 05), `next build`, and isolated Playwright E2E (`35/35` passing).
