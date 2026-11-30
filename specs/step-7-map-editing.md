# Step 7 — Interactive Map Editing

**Project:** GIS Seagrass Monitoring System  
**Status:** Agreed — ready for implementation; implementation not started
**Scope:** Frontend feature development, reusing existing backend CRUD APIs  
**Git branch:** `feat/step-7-map-editing` (to create locally)  
**Commit prefix:** `step-7:`

## 1. Objective

Allow an authenticated **admin** to create, edit, and delete Seagrass Sites and Surveys from the existing MapLibre workspace. Preserve the Step 6 read experience for anonymous, viewer, and editor users. Build incrementally: deliver a small working vertical slice before adding geometry drawing and Survey editing.

The implementation must follow the existing **Next.js feature-based** frontend; Axios (`src/lib/api.ts`), Zod, TanStack Query, Zustand, MapLibre, and the `/api/*` Caddy gateway are already present. The backend already implements Site/Survey CRUD; do not add endpoints unless a missing capability is demonstrated by verified code.

## 2. Existing contracts to preserve

| Operation | HTTP API through Caddy | Role | Notes |
| --- | --- | --- | --- |
| Create Site | `POST /api/sites` | admin | GeoJSON Feature with only `properties: {code, name}` and Polygon/MultiPolygon geometry |
| Update Site | `PATCH /api/sites/:code` | admin | `{version, name? , geometry?}`; version required, at least one editable property |
| Retire Site | `DELETE /api/sites/:code` | admin | 204 soft deletion; blocked when Surveys exist |
| Create Survey | `POST /api/sites/:code/surveys` | admin | See Step 4 body; coordinates, date, cover, species |
| Update Survey | `PATCH /api/surveys/:id` | admin | Partial changes; coordinates must be a pair |
| Delete Survey | `DELETE /api/surveys/:id` | admin | 204 hard deletion |
| Read Site detail | `GET /api/sites/:code` | public | Has `siteStatus` and `latest_survey` |
| Read Survey history | `GET /api/sites/:code/surveys` | viewer/editor/admin | Paginated; protected |

**Important response distinction:** Site POST/PATCH returns a GeoJSON Feature **without the derived `siteStatus` field**; GET Site/detail and viewport responses include derived status. Define a separate Zod write-response schema; do not reuse read `siteFeatureSchema` if it requires `siteStatus`.

**Error contract:** `{error:{code,message,details}}` through `ApiClientError`.

## 3. Milestones and minimum deliverables

### 7A — Site name editing (first vertical slice; mandatory first)

- Add an **Edit Site** action visible only to authenticated admins in the selected Site detail panel.
- Edit the existing Site name with Zod validation; load current Site name and **version** from fresh Site detail, not from potentially stale viewport GeoJSON.
- On Save, call `PATCH /api/sites/:code` with `{version, name}` using the existing Axios `apiRequest`, passing the in-memory Bearer token explicitly.
- Disable duplicate submits; expose loading, success and recoverable errors. Do not store token in persistent storage.
- On `409 VERSION_CONFLICT`, show a clear conflict message, invalidate/refetch the detail, **do not automatically overwrite** or silently retry with a new version. If `details.current` is present, allow the user to reload and inspect it before resubmission.
- On `401`, call the existing auth store's `handleUnauthorized` with the request's token and session epoch to prevent stale requests from logging out a newer session. On `403`, display forbidden without logging out.
- After success, invalidate relevant TanStack Query keys for selected Site detail and current viewport Site features. Preserve the current selection, table filters, map camera, and anonymous public map.
- Add unit tests for API request shape, successful data parsing, client validation, 401/403/409 handling, and query invalidation; add focused browser E2E for admin versus viewer.

### 7B — Site polygon creation/editing (after 7A is verified)

- Introduce a **MapLibre-compatible drawing/editing library** only after checking compatibility with repository's installed MapLibre version; evaluate Terra Draw, but do not assume unverified compatibility.
- Use draw/edit mode explicitly; while editing, avoid accidental map polygon selection and preserve standard navigation outside edit mode.
- Support creation of both Polygon and MultiPolygon Sites. If the drawing library cannot create MultiPolygons, provide another safe creation path; the read-only fallback below does not waive MultiPolygon creation.
- For edits, support Polygon and MultiPolygon where the library permits. If it cannot safely edit an existing geometry type, show that geometry read-only rather than corrupting it. Normalize as required by the API.
- For Create, collect immutable `code` and `name`; send a GeoJSON `Feature` to `POST /sites` with **no client-generated** `province_code`, `area_rai`, version or audit fields.
- For Edit, send `{version, geometry}` or `{version, geometry, name}` to `PATCH /sites/:code`.
- Render draft geometry separately from persisted geometry. Provide Cancel/Discard and a confirm-before-save path. Never treat local geometry preview as persisted.
- The backend is authoritative for geometry validity, province overlap and area in rai; surface `INVALID_GEOMETRY`, `OUTSIDE_COVERAGE`, `SURVEYS_OUTSIDE`, `DUPLICATE_CODE` and `VERSION_CONFLICT` without silently repairing spatial data.
- Verify that updates cannot strand existing Survey points beyond the **50 m geography** rule. Keep map coordinate order `[longitude, latitude]` and CRS WGS84.
- Add an admin-only **Retire Site** action with explicit confirmation. Call `DELETE /sites/:code`; on `SITE_HAS_SURVEYS`, leave the Site selected and show the rejection. On success, remove the retired Site from active map/detail/table reads without resetting unrelated filters or the map camera.

### 7C — Survey point editing (after 7B is verified)

- Admin can create a Survey point by clicking the map in an explicit Survey mode or editing coordinates in an accessible form.
- Edit surveyed date, `cover_percent`, species codes and optional note; enable update and delete for existing Surveys.
- Use Zod for client form validation, but retain backend precision and business rules as authoritative: date not in future in Thailand, cover in 0–100 with at most two decimal places, species must exist and Survey point is within 50 m of Site.
- Provide accessible species-code entry, prefilled from the Survey being edited; an empty list is valid. Let the backend reject unknown codes with a visible error. No species catalog endpoint or hard-coded copy of the backend catalog is in scope.
- After mutations, invalidate selected Site detail, Survey history, current viewport Site status and any other affected read caches. Ensure points reflect **loaded authorized pages only**; no data leak on logout/account switch.
- Survey deletion is a hard delete and requires explicit confirmation.

## 4. Suggested frontend placement

```text
frontend/src/features/
  sites/
    api.ts                           # add typed create/update/retire API methods
    schema.ts                        # distinct Site read vs write response schemas
    components/editor/
      SiteNameEditor.tsx             # 7A
      SiteGeometryEditor.tsx         # 7B
      SiteCreateForm.tsx             # 7B
  surveys/
    api.ts                           # add mutation API methods
    schema.ts                        # read vs write contracts
    components/editor/
      SurveyEditor.tsx               # 7C
  map/
    components/                     # existing workspace preserved
    hooks/                          # carefully isolate drawing lifecycle
```

Do not create empty folders/classes, a global editor state machine, a second Axios instance, duplicate Query caches, or generalized CRUD abstractions. Use React Hook Form only if the forms materially benefit; it is not required for 7A.

## 5. Architecture and security rules

1. Keep one Caddy `/api/*` gateway; do not reintroduce a Next.js API proxy.
2. Admin UI visibility is UX only; backend JWT + RBAC remains authoritative. `viewer` and `editor` cannot write.
3. Token remains memory-only per tab; clear protected data on logout/401 and protect against in-flight mutation/session races.
4. TanStack Query owns server data; Zustand owns shared UI state, not cached persisted copies of Site/Survey records.
5. MapLibre instance is not recreated per edit. Clean up drawing controls, listeners, markers, and temporary layers on cancel/unmount.
6. No backend contract/schema/migration changes, no Step 8 dashboards/exports, no unrelated architecture refactor.
7. Avoid changing previously verified Step 6 viewport-based filtering/table pagination and 375px responsive behavior.

## 6. Verification matrix

| ID | Acceptance test |
| --- | --- |
| E7-01 | Anonymous/viewer/editor can view map but cannot access active editing controls; direct write API remains forbidden |
| E7-02 | Admin can rename a Site; request includes current `version` and Bearer token; refreshed map/detail/table shows new name |
| E7-03 | Two editors using same Site version produce a `409 VERSION_CONFLICT`; no lost update; UI does not auto-overwrite |
| E7-04 | Expired token during save clears only the matching session; a concurrent new login is not invalidated by stale failure |
| E7-05 | Creating Polygon/MultiPolygon persists correct geometry, even if the chosen drawing library needs a separate MultiPolygon creation path; server computes province and area |
| E7-06 | Invalid/out-of-coverage geometry is rejected with visible error; unchanged saved geometry remains intact |
| E7-07 | Geometry edit cannot strand existing Surveys beyond 50m and cannot bypass version check |
| E7-08 | Survey create/edit/delete obeys date, cover precision, species and 50m invariants |
| E7-09 | Confirmed Site retirement removes a Site without Surveys from active reads; a Site with Surveys cannot be retired; Survey deletion requires confirmation |
| E7-10 | Cache invalidation refreshes Site status, detail, viewport and Survey list without stale protected points |
| E7-11 | Map/list filter synchronization, keyboard access and 375px viewport match Step 6 |
| E7-12 | Existing frontend Vitest + Playwright, backend unit + isolated PostGIS integration checks pass |

Commands (frontend): `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run test:e2e` (isolated environment). Do not run destructive database operations against normal development data.

## 7. Execution guidance

1. Inspect current `main`, `specs/README.md`, Step 3–6 contracts, and existing `frontend/src/features/` before modifying code.
2. Confirm Step 7 scope and split implementation into 7A/7B/7C tickets.
3. Create `feat/step-7-map-editing` in local Git; do not write directly to `main`.
4. Implement and verify **7A first**, then 7B and 7C; small commits with `step-7:` prefix.
5. Update `DESIGN.md`, `README.md` and `specs/README.md` **only to reflect verified work**. Do not mark Step 7 complete until all accepted requirements pass.
6. Review diff, security, behavior and isolated tests; stop before Step 8.

**Current state:** Scope agreed; implementation has not started. MapLibre drawing-library compatibility must be checked before 7B.
