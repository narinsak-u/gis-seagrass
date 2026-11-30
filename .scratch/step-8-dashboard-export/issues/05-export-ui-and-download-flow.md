# 05: Export UI & Download Flow (8B Frontend)

**What to build:** Implement a shared Axios blob download helper (with JSON error-blob parsing and `URL.revokeObjectURL` cleanup) and the `ExportActions` section on `/dashboard` (`features/exports/`) supporting `Sites CSV`, `Surveys CSV`, and `Sites GeoJSON` with clear scope, cap, auth/`401`, and `413` error handling plus unit tests.

**Blocked by:** 02: Dashboard UI & Navigation (8A Frontend); 03: CSV Exports Backend (8B Backend); 04: GeoJSON Export Backend (8B Backend).

**Status:** resolved

- [x] Shared Axios blob helper (`features/exports/api.ts`) downloads `Blob` responses with optional Bearer token, extracts `{ error: { code, message, details } }` from JSON error blobs (`400`, `401`, `403`, `413`), parses `Content-Disposition` filename safely with fallback, triggers browser download, and always revokes temporary `Blob` object URLs.
- [x] `ExportActions` renders on `/dashboard` showing file types, active filter scope (`province`, `from`, `to`), and explicit row/feature caps (10,000 rows CSV / 2,000 Sites GeoJSON).
- [x] `Surveys CSV` passes the in-memory token explicitly when signed in; prompts sign-in when signed out and handles `401` via `handleUnauthorized` (preserving token/sessionEpoch guard) without losing public dashboard state.
- [x] `Sites GeoJSON` is enabled when a Province filter is selected and disabled with clear inline guidance when "All Provinces" is active.
- [x] Pending downloads disable duplicate triggers and show honest busy/error states without fabricated progress percentages.
- [x] Focused Vitest tests cover download helper, error-blob parsing, `Blob` URL cleanup, `401`/`413` handling, and `ExportActions` states; lint, typecheck, and build pass.

## Answer

Implemented on `step-8/05-export-ui-and-download-flow` (`ebf738b`) and merged into `feat/step-8-dashboard-export` (`d8e4825`). Verified with `oxlint`, `tsc --noEmit`, `vitest run` (`26/26` files, `167/167` tests), `next build`, and isolated Playwright E2E (`35/35` passing).
