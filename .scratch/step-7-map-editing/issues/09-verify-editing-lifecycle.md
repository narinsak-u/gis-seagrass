# 09: Verify the complete editing lifecycle

**What to build:** Demonstrate the complete admin Site and Survey editing lifecycle while preserving the public and read-only workspace; document only behavior that has passed the agreed acceptance matrix.

**Blocked by:** 06: Create a Survey; 07: Edit a Survey; 08: Delete a Survey.

**Status:** resolved

- [x] Isolated browser workflows cover admin Site creation, rename, boundary edit, retirement, Survey creation/edit/deletion, viewer/editor/anonymous read-only roles, and direct forbidden writes.
- [x] Confirm two admins with one Site version cannot lose an update, and a stale `401` from an old session cannot sign out a newer account or restore protected Survey points.
- [x] Confirm filters, viewport-bounded table/map synchronization, selection, camera, keyboard access, and a usable 375 px layout through editing and error recovery.
- [x] Run relevant frontend focused tests, lint, typecheck, build, and isolated browser checks, plus backend unit and disposable PostGIS integration checks for the preserved spatial/auth contracts. Report failures or unverified criteria explicitly.
- [x] Update project design, user documentation, and Step roadmap only for verified work; mark Step 7 complete only when every agreed acceptance criterion passes. Stop before Step 8.

## Answer

Implemented in `ac5208e` and review correction `4d81431`. Frontend Vitest 108, typecheck, lint, production browser builds and focused isolated Playwright groups passed; backend unit 3 and disposable PostGIS integration 33 passed. All E7-01–E7-12 criteria were verified locally; Step 8 remains skipped.
