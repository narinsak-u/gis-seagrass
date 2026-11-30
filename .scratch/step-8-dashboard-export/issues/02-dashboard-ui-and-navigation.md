# 02: Dashboard UI & Navigation (8A Frontend)

**What to build:** Lift `AuthProvider` into `layout.tsx`, add shared `Map` (`/`) and `Dashboard` (`/dashboard`) header navigation, and build the `/dashboard` workspace (`features/dashboard/`) with URL-synced filters, summary cards, custom accessible SVG Site-status and Monthly cover trend charts, Province table, Step 7 mutation invalidation, and unit tests.

**Blocked by:** 01: Dashboard Read API (8A Backend).

**Status:** ready-for-agent

- [ ] `AuthProvider` is lifted into `frontend/src/app/layout.tsx` and shared header navigation links `/` (`Map`) and `/dashboard` (`Dashboard`) without resetting memory-only auth across route transitions or disrupting `/`.
- [ ] `/dashboard` syncs `province`, `from`, and `to` filters with URL search params, populates the Province dropdown from unfiltered `GET /dashboard/provinces`, validates `from <= to` and paired dates client-side, and renders explicit labels separating current Site metrics ("Sum of Site areas", current **Site status**) from date-scoped Survey metrics (`surveyPeriod`, **Monthly cover trend**).
- [ ] Zod schemas validate all four dashboard API responses; TanStack Query manages loading, empty, validation, server error, and retry states without duplicating server state in Zustand.
- [ ] Custom accessible SVG charts (Site status distribution + Monthly cover trend with explicit gaps for `null` months and textual/table equivalents) and HTML Province table work cleanly at 375 px with keyboard access and no new charting library dependency.
- [ ] Existing Step 7 Site and Survey mutations invalidate `["dashboard"]` TanStack Query keys upon success.
- [ ] Focused Vitest tests, `npm --prefix frontend run lint`, TypeScript check, and `npm --prefix frontend run build` pass.
