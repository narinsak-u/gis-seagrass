Status: ready-for-agent

# Step 7 — Interactive Map Editing

## Problem Statement

Admins can inspect Seagrass Sites and Surveys on the map but cannot maintain them there. They must use separate API clients to rename a Site, create or change its boundary, retire it, or record and correct Surveys. Editing must not expose write controls to other roles, discard newer changes, or disrupt the existing public map.

## Solution

Add admin-only editing to the existing map workspace in three verified increments: Site name editing (7A), Site geometry creation/editing and retirement (7B), then Survey creation/editing/deletion (7C). Keep the current anonymous, viewer, and editor read experience. Use the existing backend write contracts; display server validation and concurrency failures without silently repairing spatial data or overwriting another admin's changes.

## User Stories

1. As an anonymous visitor, I want to continue browsing active Sites and Site status without signing in, so that editing does not restrict public access.
2. As a viewer, I want to continue reading authorized Survey history without write controls, so that I can inspect observations safely.
3. As an editor, I want the same read-only map and history experience without Site or Survey write controls, so that the UI reflects my actual permissions.
4. As an admin, I want an Edit Site action on a selected Site, so that I can change its name in context.
5. As an admin, I want the editor to load the latest Site name and version, so that I do not submit against a stale viewport snapshot.
6. As an admin, I want to see validation feedback for an invalid Site name, so that I can correct it before saving.
7. As an admin, I want Save disabled while a Site mutation is pending, so that one action does not submit twice.
8. As an admin, I want clear progress and success feedback, so that I know whether a Site edit persisted.
9. As an admin, I want a Site version conflict explained without automatic retry, so that another admin's changes cannot be overwritten silently.
10. As an admin, I want to reload and inspect the current Site after a conflict before resubmitting, so that I can decide how to reconcile my edit.
11. As an admin, I want Site edits to refresh the selected detail, viewport polygons, and table without changing my filters, selection, or camera, so that I can keep my place.
12. As an admin, I want to create a Site with an immutable code, name, and Polygon boundary, so that it appears in active monitoring.
13. As an admin, I want to create a Site with a MultiPolygon boundary even if the drawing library lacks native MultiPolygon creation, so that disjoint monitored areas can be represented.
14. As an admin, I want explicit draw and edit modes, so that map navigation and Site selection behave normally outside editing.
15. As an admin, I want a distinct draft boundary with Cancel/Discard and confirmation before Save, so that I can distinguish a preview from saved geometry.
16. As an admin, I want to edit a supported Site boundary while retaining version protection, so that I can correct it without losing another admin's updates.
17. As an admin, I want an unsupported existing MultiPolygon shown read-only rather than converted or damaged, so that editing limitations never corrupt a Site.
18. As an admin, I want invalid or out-of-coverage boundaries rejected visibly while the saved boundary remains unchanged, so that I can repair my draft safely.
19. As an admin, I want an edit that would place linked Surveys beyond 50 meters rejected visibly, so that observations stay linked to a valid Site boundary.
20. As an admin, I want to retire a Site with explicit confirmation, so that I do not remove it from active monitoring by accident.
21. As an admin, I want retirement blocked visibly while Surveys are linked, so that their historical Site remains available.
22. As an admin, I want a successfully retired Site removed from active map, detail, and table reads without resetting unrelated workspace state, so that the display matches the server.
23. As an admin, I want to add a Survey at a chosen point or by accessible longitude/latitude entry, so that I can record observations without a mouse.
24. As an admin, I want to edit a Survey's date, cover, species codes, note, and point, so that I can correct observations.
25. As an admin, I want existing species codes prefilled and an empty species list accepted, so that I can preserve or clear associations intentionally.
26. As an admin, I want unknown species codes rejected with a visible server error, so that I can correct the codes without relying on a stale catalog.
27. As an admin, I want dates, cover precision, coordinate pairs, and Site distance validated, so that the Survey matches the monitoring rules.
28. As an admin, I want Survey deletion explicitly confirmed, so that a permanent deletion is deliberate.
29. As an admin, I want Site status, selected detail, and authorized Survey history refreshed after Survey writes, so that I see the latest assessment.
30. As a signed-out visitor, I want previously loaded Survey points cleared while public Sites remain visible, so that protected observations are not exposed.
31. As a person switching accounts, I want in-flight requests from the prior session ignored or cancelled, so that an old response cannot alter my new session or protected map data.
32. As a keyboard or small-screen user, I want editing controls usable at 375 px without breaking map/list synchronization, so that I can complete the same tasks accessibly.

## Implementation Decisions

- Implement in order: 7A Site name editing, verify it, then 7B Site geometry creation/editing and Site retirement, verify it, then 7C Survey editing. Do not claim Step 7 complete until all accepted behaviors are verified.
- Follow the existing feature-based frontend. Reuse the one same-origin Axios client and Caddy `/api/*` gateway, Zod at response/form boundaries, TanStack Query for remote data, Zustand for UI/session state, and the existing MapLibre instance. Keep access tokens in memory and pass them explicitly to protected writes.
- Admin-only controls are a usability gate, not authorization. The backend remains authoritative: only admin may write, viewer/editor may read protected history, and public Site reads remain available without authentication.
- Site creation sends only a GeoJSON Feature with code, name, and Polygon/MultiPolygon geometry. Site PATCH sends the current version and name and/or geometry. The Site code is immutable; Province, area, version increments, and audit fields are server-owned. Site POST/PATCH responses require a distinct write-response parser because public Site reads include derived Site status and writes do not.
- Start name editing from a fresh Site detail request rather than cached viewport data. On `VERSION_CONFLICT`, present the conflict and allow a deliberate reload/inspection of `details.current` when available; never auto-overwrite or retry with a newer version.
- Treat `401` on a mutation as unauthorized only for the token and session epoch that sent it; `403` shows forbidden without signing out. Prevent a completed mutation from an old session from repopulating protected data or changing a new session.
- Invalidate the affected detail and viewport queries after Site writes. Preserve filters, selection where the Site remains active, camera, pagination behavior, and the public map; after retirement clear the retired selection and refresh active views.
- Validate drawing-library compatibility with the installed MapLibre version before 7B. Support creation of both Polygon and MultiPolygon, using a safe alternate MultiPolygon creation path if needed. Existing unsupported geometry may be read-only for editing. Render drafts separately, require an explicit editing mode and save confirmation, and clean up drawing controls and listeners.
- Keep WGS84 longitude/latitude order. The backend decides topology validity, positive Province overlap, computed area, and whether linked Surveys remain within 50 meters measured on geography. Surface `INVALID_GEOMETRY`, `OUTSIDE_COVERAGE`, `SURVEYS_OUTSIDE`, `DUPLICATE_CODE`, and `VERSION_CONFLICT` without silently changing geometry.
- Site retirement calls the existing soft-delete operation with confirmation. A Site with linked Surveys receives `SITE_HAS_SURVEYS` and stays selected. A retired Site's code remains reserved.
- Survey creation uses the existing Site-scoped write operation; Survey PATCH and hard deletion use the existing Survey operations. Coordinates are a pair. Date is a real date not after today in Thailand; cover is 0–100 with at most two decimal places; species codes must exist; the point must be no more than 50 meters from the Site. The server has final authority.
- Provide accessible species-code entry, prefilled on edit; allow an empty list and show unknown-code errors. Do not invent a species catalog endpoint or hard-code a duplicate catalog in the frontend. Parse Survey read and write responses separately because writes include Site status and history items have a distinct shape.
- Confirm hard deletion of a Survey. After Survey writes, refresh selected Site detail, authorized Survey history, Site status, and current viewport features; Survey points may represent only loaded authorized history pages. Clear protected caches and points on logout, token rejection, and account switch.
- No backend contracts, schema, or migration changes are planned. Keep the current viewport-bounded table/filter behavior, responsive layout, and keyboard access.

## Testing Decisions

- Primary seam: existing Playwright browser workflows through the actual Caddy gateway, frontend, Nest API, and disposable PostGIS environment. Test observed admin actions, viewer/editor/anonymous gates, persisted responses, map/list/detail refresh, confirmations, geometry outcomes, and 375 px/keyboard behavior. Reuse the established isolated Compose setup and seeded role accounts; never mutate the normal development database.
- Focused existing feature-level Vitest seam covers request shapes and Zod parsing, invalid form input, `401`/`403`/`409` session and conflict behavior, and affected TanStack Query invalidation where a browser test cannot deterministically isolate a race. Do not add a new adapter or test-only interface.
- Tests should assert consumer-visible behavior and server contracts, not component wiring, implementation names, or incidental defaults. A stale-version request must not overwrite; a stale-session response must not sign out the next account; invalid geometry must leave persisted geometry intact.
- Prior art: existing feature tests cover Site detail queries and Survey history; existing browser workflows cover Site selection, role-gated history, API writes, and logout in the same isolated environment. Reuse their seams rather than inventing a parallel harness.
- Verify 7A before beginning 7B and 7B before beginning 7C. Final acceptance covers the agreed Step 7 matrix, targeted frontend Vitest/Playwright checks, frontend lint/typecheck/build, and isolated backend unit/PostGIS integration checks relevant to preserved contracts. Report any unverified acceptance criterion instead of marking the Step complete.

## Out of Scope

- New backend endpoints, a species catalog endpoint, backend schema/migrations, and changed authentication or authorization policy.
- Step 8 dashboards/exports, unrelated frontend refactors, a new Axios client or proxy, duplicate server-data stores, a general CRUD framework, and speculative editor state machinery.
- Automatically repairing geometries, guessing unknown species codes, restoring retired Sites, or promising edits to existing geometry types the chosen drawing tool cannot safely handle.
- Showing nationwide Site geometries or Survey points that were not loaded for the selected authorized Site.

## Further Notes

- Canonical requirements and acceptance matrix: [Step 7 implementation spec](../../specs/step-7-map-editing.md). The repository glossary defines Site, Site retirement, Survey, and Site status; frontend state and persistence rules follow the existing design decisions.
- The 7B drawing-library compatibility check is an implementation gate, not permission to omit MultiPolygon creation. Step 7 is agreed but not implemented. Use the `step-7:` commit prefix and do not begin Step 8 automatically.
