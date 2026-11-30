# 01: Rename a Site

**What to build:** An admin can rename the selected Site from its detail panel, see the saved name in the map and table, and resolve a concurrent edit without overwriting it. Anonymous, viewer, and editor users keep their read-only experience.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Only an authenticated admin sees an active Edit Site action; other roles retain their current Site detail and Survey history views.
- [x] Opening the editor obtains fresh Site detail with current name and version rather than relying on viewport data; the submitted name is validated and the request includes that version and the current in-memory Bearer token.
- [x] Saving prevents duplicate submissions and shows progress, success, and recoverable errors. The Site detail, viewport, and table refresh without resetting selection, filters, map camera, or public browsing.
- [x] A `VERSION_CONFLICT` explains the conflict, presents a deliberate reload/inspection path for the current Site, and never automatically retries or overwrites.
- [x] A `401` affects only the matching token/session epoch; `403` displays forbidden without logging out. A stale mutation cannot alter a newer session.
- [x] Focused feature tests cover request shape, parsed write response, validation, `401`/`403`/`409`, and cache refresh. An isolated browser test demonstrates admin rename and viewer read-only behavior.

## Answer

Implemented on `feat/step-7-map-editing` in `8556cfa` and review correction `4d81431`; focused Vitest and isolated browser rename/conflict workflows passed.
