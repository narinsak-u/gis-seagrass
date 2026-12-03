# GIS Seagrass — Senior Add-ons Implementation Specification (Steps 3 & 6)

**Status:** Draft — not implemented or verified  
**Status:** Implemented and locally verified on disposable PostGIS and isolated Playwright; accepted-work commits pending (supplied input is extracted SHP/SHX/DBF, not ZIP/PRJ)
**Repository basis:** `narinsak-u/gis-seagrass`, `main` at `9ee31757789d1a63a83a69c9c1e656ebf97ed883` (read-only review)  
**Scope:** Step 3 spatial/API/import enhancements and Step 6 map experience enhancements; no Step 7 or Step 8 feature work  
**Commit prefixes:** `step-3:` for Step 3 changes; `step-6:` for Step 6 changes (keep independent commits)

## Overview

This single implementation spec consolidates both previously drafted Senior-only enhancement specs, retaining their detailed requirements and independent acceptance gates. **Implement and verify Step 3 and Step 6 as separate units** even though they share one specification. Keep the existing backend Clean Architecture, Drizzle-first persistence, frontend feature-based architecture, viewport-only map requests, Caddy `/api/*` routing, and current public/protected API semantics.

| Area | Senior outcomes | Verification highlights |
| --- | --- | --- |
| Step 3 — Spatial Integrity | `SITE_OVERLAP` when active polygons overlap by >1 m²; preserve imports; `SURVEYS_OUTSIDE` includes IDs; concurrent Site/Survey operations remain valid | PostGIS boundary and concurrency tests |
| Step 3 — Reference Data | Explicit EPSG:32647 import, separate reference layer, `/reference.geojson?bbox=&zoom=` | Real zoom-10 <=300 ms and <=500 KB benchmark; zoom>=14 full geometry |
| Step 6 — Map Controls | Layer visibility with Survey zoom>=12 or selection; at least 2 basemaps | MapLibre lifecycle and access-control E2E |
| Step 6 — Shareable URLs | Restore `?site=...&province=...` and selected filters | Direct load, refresh, Back/Forward, 375px UI |

---

## Part A — Step 3: Spatial Integrity & Reference Performance

### 1. Goal and precise scope

Extend the existing Step 3 Site API and Step 2 importer to fulfill **all four Senior-only requirements** without changing normal Site/Survey CRUD contracts or the flat four-layer Clean Architecture:

1. Reject overlapping interiors of active Site polygons when **intersection area exceeds 1 m²**; mere touching and overlap <= 1 m² are allowed. Return `409 SITE_OVERLAP`. Enforce same rule for seed Site import, rejecting later overlapping records.
2. When a geometry PATCH would leave existing Surveys farther than **50 m** from the new Site, return `409 SURVEYS_OUTSIDE` including `error.details.surveyIds`.
3. Preserve correctness when a geometry shrink and Survey insertion occur concurrently (shared Site lock/transaction), documented in `DESIGN.md`.
4. Import the supplied extracted `seagrass_large_utm/` SHP, SHX, and DBF components as a **separate reference GIS layer** with explicit source CRS **EPSG:32647** (input lacks `.prj`). Provide `GET /reference.geojson?bbox=&zoom=` with zoom-dependent simplification. For bbox covering one province at zoom 10: **<= 300 ms** response time and **<= 500 KB** body; at zoom >= 14 return full-detail geometry. Publish reproducible benchmark measurements in README.

**Baseline assessment (before the Senior add-on):** Site/Survey `FOR UPDATE` and atomic transactions existed; `SURVEYS_OUTSIDE` omitted Survey IDs; Site overlap was allowed; no reference layer endpoint/import existed. The acceptance checks below govern the current extension.

### 2. Invariants / non-goals

- Retain `sites`, `surveys`, `provinces` schema semantics, permanent Site code reservation, version conflict behavior, geometry validity/coverage rules, PostGIS geography area calculations, Survey 50m tolerance, `204` deletion, error envelope `{error:{code,message,details}}`, and existing RBAC.
- Only **active**, non-soft-deleted Site geometries count as overlap blockers; exclude *the same Site ID* during geometry PATCH. A soft-deleted record's **code** remains reserved under the existing policy.
- Do not change existing import order or idempotency, repair invalid shapes, swap axis order or reproject source files implicitly.
- Reference polygons are **not** operational Sites: no Site codes/status, Survey linkage, or cross-entity overlap restriction on reference features.
- No vector tile server, Redis, general-purpose GIS query framework, or Step 7/8/9 feature work.
- The supplied source consists of extracted SHP, SHX, and DBF files in `backend/seed-data/seagrass_large_utm/`; the original ZIP and `.prj` are absent. Verify CRS, schema, and performance using those actual components; do not claim ZIP decoding was tested or fabricate a ZIP.

### 3. Senior requirement S3-S01 — Site overlap

#### Business semantics

- Reject **only if** `ST_Area(ST_Intersection(candidate.geom, other.geom)::geography) > 1` m², after validating both geometries; `ST_Intersects` includes touching, but zero-area boundaries are allowed.
- Use PostGIS spatial-index candidate filtering before expensive intersection area, for example `other.geom && candidate.geom` and `ST_Intersects`; avoid computing intersection for every Site.
- Apply on `POST /sites`, geometry `PATCH /sites/:code`, and each new eligible Site in Step 2 importer; do not reject a name-only PATCH.
- API: HTTP 409, code `SITE_OVERLAP`, stable message, `details` object. Overlap identities/areas may be added only if safe and documented; no new required fields specified by assignment.
- Import: later overlapping candidate is rejected with row/feature index and reason `SITE_OVERLAP` in `import_report.csv`; first accepted feature wins. Existing stored active Sites always block new imports. Preserve deterministic file order.

#### Concurrency requirement

A `SELECT` overlap check alone is **not** safe against two concurrent Site inserts. Implement **transaction-scoped serialization of Site geometry writes** (e.g. `pg_advisory_xact_lock` with a fixed documented application key), protecting check + write in the *same transaction* for Site create, geometry update and Site import. Do not rely on the importer's existing session-level advisory lock alone, because API geometry writes must coordinate too.

**Lock order:** acquire the geometry-write advisory lock **before** any Site row lock in participating geometry-write paths. Preserve Site row locks for Survey/geometry concurrency. Audit other pathways to ensure no reverse order/deadlock. Use dedicated transactions and keep the advisory lock scoped to them; return 409 for overlap, not a raw database error.

Do not extend the global geometry advisory lock to Survey-only writes unless a demonstrated invariant requires it. Benchmark lock contention separately from query execution.

### 4. S3-S02 — SURVEYS_OUTSIDE IDs

- Extend the current `SiteSurveyConstraintRepository` interface from boolean-only `hasSurveysOutside(...)` to a method returning **deterministically ordered offending Survey IDs** (ascending numeric Survey ID; no duplicates).
- During geometry PATCH, after acquiring and holding the Site lock, query all linked Survey points farther than 50 meters from the candidate polygon via `NOT ST_DWithin(surveys.geom::geography, candidate.geom::geography, 50)`.
- Return `409` with envelope, for example:

```json
{"error":{"code":"SURVEYS_OUTSIDE","message":"Geometry would strand linked Surveys","details":{"surveyIds":["12","15"]}}}
```

**Serialization decision:** existing Survey API returns 64-bit IDs as **strings** to avoid JavaScript precision loss. Keep strings here unless a confirmed assignment acceptance test explicitly requires JSON numbers; document the choice. Never send truncated IDs. No partial Site update on conflict.

### 5. S3-S03 — Geometry edit × Survey creation race

The existing shared Site-row `FOR UPDATE` ordering is the foundation:

1. Geometry change starts a transaction, obtains the geometry-write advisory lock, then locks the target active Site row; checks version, spatial validity, overlap, and the existing Survey locations; then writes geometry/commits.
2. Survey insert/update starts its transaction and locks the same active Site row **before** checking 50m distance and inserting/updating the Survey.
3. When both happen concurrently, the later operation rechecks against the committed geometry or Survey state after acquiring the Site lock.

Ensure import Survey writes observe the same lock and rollback rules. Document exact lock order in `DESIGN.md` and prove no deadlocks in parallel tests; concurrency correctness must be checked using a real PostGIS database, not mocks.

### 6. S3-S04 — Separate UTM reference layer

#### Ingestion

- Introduce a dedicated reference table (e.g. `reference_features`) via a **new versioned migration**, never modify previously applied migrations.
- Use a separate import command/phase. Read the supplied extracted shapefile components and geometry metadata; source EPSG:32647 is **explicitly declared** since `.prj` is missing. Transform to target EPSG:4326 with PostGIS `ST_Transform` (or equivalent verified CRS-correct import tool). Never relabel UTM coordinates as 4326 with `ST_SetSRID` alone.
- Store raw/full-detail geometry, stable reference ID, and GiST spatial index. Use original attributes only if present; preserve provenance and per-record rejection/reporting. Never modify source shapefile components.
- Implement re-runnable, conflict-safe import and document source-specific failures. Ensure reference import does not silently become a startup prerequisite for existing small-data deployments without reference data.

#### Read endpoint

```http
GET /reference.geojson?bbox=minLon,minLat,maxLon,maxLat&zoom=10
```

- BBOX required, WGS84 lon/lat order, valid bounds; zoom required numeric/integer within documented supported map range; reject malformed inputs with shared error envelope and 400.
- Query **only bbox-intersecting** reference features. Low zoom: generalize geometry based on zoom using `ST_SimplifyPreserveTopology` or another explicitly justified strategy in a suitable metric CRS; never drop the feature merely to meet size budget without documenting tiling/feature cap behavior.
- Zoom >= 14 must return original full-detail geometry (not pre-simplified storage). Ensure correct GeoJSON coordinate order and valid FeatureCollection.
- Make thresholds deterministic; avoid arbitrary hidden truncation. If zoom 10 cannot meet 500 KB for the supplied extracted reference source, change the query/generalization strategy and measure again; do **not** claim compliance by benchmarking an empty bbox.

#### Performance acceptance

- Define one-province bbox and zoom 10 with actual reference features, workstation/runtime specs, DB condition, cache state, dataset row count, and exact request URL.
- Measure real HTTP request end-to-end latency (not just SQL query time), 10 warm repetitions plus at least one cold run, and returned payload bytes; report p50/p95/max and payload size in README. **Every claimed compliant measurement must be <=300 ms and <=500 KB**; separately explain cold/warm differences and variance.
- Inspect `EXPLAIN (ANALYZE, BUFFERS)` for spatial index usage under realistic data. Confirm zoom 14 returns unsimplified geometry through geometric comparison.
- This target is hardware/dataset-dependent; leave status unverified rather than invent benchmark numbers.

### 7. Implementation boundaries and likely files

```text
backend/src/sites/application/site-write.repository.ts
backend/src/sites/infrastructure/drizzle-site-write.repository.ts
backend/src/surveys/application/site-survey-constraint.repository.ts
backend/src/surveys/infrastructure/drizzle-site-survey-constraint.repository.ts
backend/src/site-survey-workflows/application/site-survey-coordinator.ts
backend/src/import/application/import-sites.ts
backend/src/import/infrastructure/...
backend/src/reference/{application,infrastructure,presentation,reference.module.ts}  # new reference read/import feature only
backend/src/platform/database/migrations/0004_...sql                          # next available migration, inspect journal first
backend/tests/sites/* and backend/tests/import/*
README.md; DESIGN.md; specs/README.md
```

Keep Drizzle-first policy (ADR-0003). Parameterized PostGIS `sql` expressions are fine; prefer a focused raw CTE only where clearer. Do not invent a GenericSpatialRepository.

### 8. Tests and acceptance criteria

| ID | Integration/contract check |
| --- | --- |
| S3-S01 | Two Site polygons sharing boundary only: accepted |
| S3-S02 | Overlap 0.99 m² and exactly 1.00 m²: accepted; >1 m²: 409 SITE_OVERLAP |
| S3-S03 | POST and geometry PATCH enforce overlap; name-only PATCH unaffected; soft-deleted geometry excluded |
| S3-S04 | Import rejects later overlapping row and records `SITE_OVERLAP`; repeat import remains idempotent |
| S3-S05 | Two simultaneous overlapping POSTs: one commits; one gets 409; no double acceptance |
| S3-S06 | Geometry shrink with 2 out-of-distance Surveys: 409 with sorted `surveyIds`; geometry/version remain unchanged |
| S3-S07 | Concurrent Survey insert vs Site shrink: final committed state always respects 50m; no deadlock |
| S3-S08 | Supplied extracted SHP/SHX/DBF imported as EPSG:32647 → 4326, with correct location and spatial index; ZIP-specific behavior is not claimed |
| S3-S09 | Reference zoom 10 one-province bbox: real HTTP timing <=300 ms and payload <=500 KB, documented |
| S3-S10 | Reference zoom >=14 returns original geometry, malformed bbox/zoom rejected |

**Required tooling:** backend build/typecheck, unit + isolated PostGIS integration, import twice, spatial boundary tests, parallel concurrency tests, benchmark script. No tests against development/production volumes.

### 9. Implementation tickets

1. **S3-01** — Baseline, confirm test fixtures and existing lock topology; record source ZIP availability.
2. **S3-02** — Atomic Site overlap validation for API + Import with transaction advisory lock and tests.
3. **S3-03** — `SURVEYS_OUTSIDE` offending ID payload and concurrent geometry/Survey race tests.
4. **S3-04** — UTM reference data migration/import, CRS and idempotency tests.
5. **S3-05** — Reference bbox/zoom simplification endpoint and reproducible benchmark.
6. **S3-06** — Regression sweep, ADR/DESIGN/README evidence, independent verification.

### 10. Definition of done

- [x] All four Step 3 Senior requirements have real tests, not only design notes.
- [x] API and import agree on `>1 m²` overlap policy; concurrent writes cannot bypass it.
- [x] `SURVEYS_OUTSIDE` exposes correct Survey IDs without precision loss.
- [x] Site–Survey races preserve the 50m invariant and version/locking rules.
- [x] UTM reference data is ingested correctly with a dedicated indexed table and re-runnable process (verified on the supplied extracted SHP/SHX/DBF components; ZIP archive not supplied).
- [x] `/reference.geojson` returns zoom-dependent GeoJSON and meets the **measured** zoom-10 targets for the full Province 82 Phang Nga bbox `97.9,8.45,98.95,9.1`: 462,901 B and 297.443 ms cold, 199.710 ms warm p50 / 211.351 ms max, 3,254 source features represented without truncation. The cold run has 2.557 ms headroom and OS cache was not cleared; see README for conditions.
- [x] Original Step 1–6 contracts and regressions still pass, no unrelated features or destructive test-data operations.
- [ ] `DESIGN.md` explains concurrency, `README.md` contains current benchmark conditions/results, and accepted work is committed as `step-3:`.

---

## Part B — Step 6: Layer List, Basemap Switching & Shareable URL

### 1. Objective and exact Senior scope

Implement **all three** optional Step 6 Senior add-ons while preserving the current verified viewport-only map/table behavior:

1. **Layer list panel** with per-layer visibility toggles. Survey points appear at **zoom >=12 OR when a Site is selected**.
2. **Basemap switcher** with at least **2 working** basemap styles.
3. **Shareable URL state** (e.g. `?site=TRG-001&province=92`) that restores the same meaningful page state after opening a link.

No Step 7 drawing/editing or Step 8 dashboard/export is authorized. Keep Next.js, MapLibre, Axios/Zod, TanStack Query, Zustand, and existing Caddy `/api/*` routing; avoid a new global state framework.

### 2. Existing implementation to reuse

- `frontend/src/features/map/hooks/useSeagrassMap.ts`: one MapLibre instance, map event lifecycle, popup, viewport events.
- `frontend/src/features/map/map-layers.ts`: Site/Province/Survey source and layer IDs, layer registration/order.
- `frontend/src/features/map/components/MapWorkspace.tsx`: BBOX queries, map shell and status.
- `frontend/src/features/sites/components/SitesWorkspace.tsx`: selected Site, filters, map/list coordination.
- `frontend/src/features/sites/state/workspace-store.ts`: shared filter/selection/page state.
- `frontend/src/features/surveys/hooks/useSurveyHistory.ts`: protected selected-Site history and **only its loaded pages**; current Survey points do not cover all bbox-visible Surveys.

These are migration targets, not evidence that the Senior features are already implemented.

### 3. Requirement S6-S01 — Layer list

**Visible toggles:** Sites, Provinces, Surveys. A compact accessible layer-list panel on desktop and 375px mobile; communicate enabled/disabled state with labels and keyboard focus.

**Default proposed visibility:** Sites ON, Provinces ON, Surveys ON (subject to zoom/auth/selection visibility rules). Toggle intent is independent of eligibility: hiding Surveys explicitly overrides automatic eligibility.

**Survey rendering eligibility:**

```
showSurveyPoints = surveyLayerEnabled
  && authenticatedRoleAllowed
  && (zoom >= 12 || selectedSiteCode !== null)
```

- The current selected-Site history supplies points **only for loaded pages**; do not claim these represent all points in a viewport.
- To meet the zoom>=12 branch when **no Site is selected**, implement a bounded **protected viewport Survey points read** if not already present, for example `GET /surveys.geojson?bbox=...` (endpoint path is a design decision; not prescribed by PDF). Return a minimal GeoJSON FeatureCollection, enforce viewer/editor/admin JWT, explicit bbox validation and safe response limits. Do not expose private audit data or unbounded surveys. Reuse current Site bbox/debounce flow and cancel stale requests.
- When a Site is selected, selected-Site history takes precedence for its points. Define the combination behavior to avoid duplicates (recommend: selected Site points only when selected; bbox points when not selected at zoom>=12).
- Anonymous users must not trigger protected Survey requests; show unavailable/Sign-in hint instead of silent leakage.
- Apply MapLibre `layout.visibility` to all corresponding layers (e.g. Survey points + halo, Province boundary/fill/casing, Site outline/fill), not only CSS display or a blank React wrapper.
- Keep chosen visibility settings across style changes; legend/status semantics unchanged. Layers re-register after `setStyle()` and must not duplicate sources or event handlers.
- Avoid fetching Survey data at low zoom with no selected Site. Toggle and zoom changes must cancel/disable unnecessary queries.

### 4. Requirement S6-S02 — Switch between >=2 basemaps

- Preserve existing OpenFreeMap Liberty basemap as the default. Choose a **second real, reachable, legally usable** basemap style (e.g. another appropriately licensed style/provider), verifying attribution, request limits and availability before implementation. Do not invent a URL or rely on an unavailable API key.
- Provide a named, keyboard-accessible selector showing current choice. Maintain center, zoom, pitch/bearing if present, selection, filters, visibility toggles, and survey points when switching.
- MapLibre `setStyle()` clears custom sources/layers: on new `style.load`, re-register *all* Seagrass/Province/Survey layers through existing `ensureSeagrassMapLayers` and reapply selection + visibility. Prevent duplicate `click` and pointer event handlers and remove popups/listeners on unmount.
- Preserve OSM/OpenMapTiles/provider attribution. Handle style URL failure with recoverable error and fallback to previously working basemap, without losing current viewport.
- No simultaneous initialization of 2 Map instances and no separate basemap library.

### 5. Requirement S6-S03 — Shareable URL state

#### Canonical parameters (proposed minimum)

```text
/?site=TRG-001&province=92&status=good&q=sea&basemap=liberty
```

- **Required to meet source examples:** `site` (selected Site code) and `province` (current province filter).
- **Recommended to restore meaningful view:** `status`, `q` (filter/search), and optionally `basemap`, `layers`, and map camera (zoom/center). Only persist a field if restoration is reliably implemented and tests cover it. Do not persist token, role, email, survey private content, or session epoch.
- Parse query params with strict allowlisted keys, bounded lengths, valid enum codes, supported basemap key and safe WGS84 camera values (when provided). Ignore/remove invalid keys without crashes or injecting untrusted HTML.
- On initial load, parse URL **before** default UI state overwrites it; restore province/filter in Zustand, fetch selected Site detail by code, then fit map to Site geometry even if Site is not in initial bbox. Anonymous user can restore public Site selection but not protected Survey details.
- Use `history.replaceState` for rapid/debounced filter/camera changes to avoid one browser-history entry per map pan; use `pushState` only for deliberate navigation where Back behavior is required. Support `popstate` and Back/Forward restoration.
- Prevent `URL ↔ Zustand ↔ Map fitBounds ↔ BBOX Query` feedback loops; use a hydration/restoration guard and compare canonical state before writing. Do not request nationwide GeoJSON to find a selected Site.
- If Site is deleted/invalid: show recoverable not-found and keep or canonicalize the URL according to a documented policy; never silently select a different Site.
- Shareable URL must work on direct load, refresh, copy/paste/new tab, browser Back/Forward, and on 375px UI.

### 6. Architecture and data flow

```text
URL (?site=...&province=...)
  ↕ parse/serialize + hydration guard
Zustand workspace state / local basemap+layer state
  ↙                      ↘
MapWorkspace (BBOX)        Site detail by code
  ↓                       ↓
TanStack Query             Site panel + fitBounds
  ↓
MapLibre (one map; style-aware layer registration)
  ├─ Sites / Provinces (viewport only)
  └─ Surveys: selected-site loaded pages OR auth-scoped bbox points at zoom>=12
```

Prefer small pure helpers (`parseMapUrlState`, `serializeMapUrlState`, `shouldShowSurveyPoints`, `applyLayerVisibility`) and narrow UI components (`LayerList`, `BasemapSelector`), not a new orchestrator/controller framework.

### 7. Likely files and limited backend addition

```text
frontend/src/features/map/components/LayerList.tsx             # new
frontend/src/features/map/components/BasemapSelector.tsx       # new
frontend/src/features/map/map-constants.ts
frontend/src/features/map/map-layers.ts
frontend/src/features/map/hooks/useSeagrassMap.ts
frontend/src/features/map/components/MapWorkspace.tsx
frontend/src/features/sites/components/SitesWorkspace.tsx
frontend/src/features/sites/state/workspace-store.ts
frontend/src/features/map/url-state.ts                         # new pure helper
frontend/src/features/surveys/api.ts                           # bbox points, if required
frontend/src/features/surveys/queries.ts                       # if useful
backend/src/surveys/{application,infrastructure,presentation}  # only bounded Survey points read
frontend/src/features/map/tests/*; frontend/e2e/*; backend/tests/surveys/*
specs/README.md; README.md; DESIGN.md
```

Do not add an unauthenticated Survey-points endpoint. Any newly added API must preserve error envelopes and current authorization behavior, and should be documented in `/docs`.

### 8. Test matrix / acceptance

| ID | Test/evidence |
| --- | --- |
| S6-S01 | Layer List shows Sites, Provinces, Surveys; toggles hide/show actual MapLibre layers |
| S6-S02 | At zoom 11.99 with no selected Site, Survey points are absent and no protected bbox Survey request fires |
| S6-S03 | At zoom 12 with authorized user, Survey points for current bbox load even without Site selection |
| S6-S04 | At zoom below 12 with selected Site, loaded selected-Site points remain visible (unless toggled off) |
| S6-S05 | Anonymous users do not receive/retain protected Survey features; logout clears them |
| S6-S06 | Switching between two real basemaps preserves current Site selection, camera, layers, and attribution |
| S6-S07 | Basemap switch does not double-register sources/events or lose Survey popup handling |
| S6-S08 | Direct URL `?site=TRG-001&province=92` selects correct Site and province filter after hydration |
| S6-S09 | Refresh, copy/open in new tab, Back/Forward reproduce expected public page state |
| S6-S10 | Invalid URL values fail gracefully; no token or sensitive data in URL |
| S6-S11 | Filtering, bbox debounce, stale-response cancellation, table/map synchronization still pass |
| S6-S12 | 375px mobile and keyboard-accessible layer/basemap controls pass Playwright/browser verification |

**Verification commands** (from `frontend/`): `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, and isolated `npm run test:e2e`; run backend build/PostGIS integration if adding bbox Survey API. Do not treat tests not actually executed as passing.

### 9. Implementation tickets

1. **S6-01** — Baseline Step 6 regression/Browser E2E; confirm second basemap provider/licensing.
2. **S6-02** — Layer list and MapLibre layer visibility; unit tests.
3. **S6-03** — Protected viewport Survey points API and zoom gating, authorization and no-leak tests.
4. **S6-04** — Second basemap and robust custom-layer rehydration/attribution.
5. **S6-05** — URL parse/serialize, initial hydration, browser Back/Forward and Site deep link.
6. **S6-06** — 375px accessibility, regression, README/DESIGN and independent verify.

### 10. Definition of done

- [ ] Layers are controllable through accessible layer list, with correct zoom>=12 OR Site-selected Survey visibility.
- [ ] Survey data remains role-protected and correctly scoped; no misleading claim of complete history.
- [ ] At least two functional, attributed basemap styles can be selected without losing GIS overlays.
- [ ] Shareable links restore selected Site and province and survive refresh/Back/Forward without URL-update loops.
- [ ] Existing Step 6 viewport-only geometry, synchronized table, auth, loading/errors and mobile accessibility continue working.
- [ ] Frontend unit/Playwright and any added backend PostGIS integration tests pass; docs reflect implementation.
- [ ] Only verified work committed with `step-6:`; do not start Step 7/8 automatically.

---

## Combined delivery and verification policy

1. Confirm implementation branch and current worktree, verify the baseline tests and existing specs before editing. Do not overwrite unrelated changes.
2. Apply Step 3 changes in small `step-3:` commits: atomic overlap/check-write protection, offending Survey IDs, race tests, separate reference ingestion, reference endpoint and real performance measurements. The supplied extracted shapefile components must be available before claiming acceptance for that portion; ZIP-specific import remains unverified because no ZIP was supplied.
3. Apply Step 6 changes in separate `step-6:` commits: layer list, protected Survey zoom behavior, second basemap, URL hydration/history support, accessibility and E2E tests.
4. Preserve the original Step 1–6 acceptance contracts, the Step 9 Caddy gateway and all RBAC/data-privacy boundaries. Do not implement Step 7/8 along the way.
5. Run Backend unit/integration tests against **disposable PostGIS**, frontend lint/typecheck/build/unit tests and isolated Playwright E2E. Report commands and actual outcomes; unexecuted tests and benchmarks are not passing evidence.
6. Update `specs/README.md`, `README.md` and `DESIGN.md` only to reflect verified behavior, document spatial locking and reproducible benchmark conditions. Mark criteria complete only with evidence.
