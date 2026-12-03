Status: implemented and locally verified; Step 3 and Step 6 committed separately

## Problem Statement

Active Sites can acquire overlapping interiors through API writes or seed import, geometry changes reject stranded Surveys without identifying them, and spatial correctness under concurrent writes needs explicit proof. A supplied UTM reference dataset is not available as a separate, performant map layer. The map lacks layer visibility controls, a second basemap, and links that restore a selected Site and filters. Users need these Senior add-ons without losing the existing Site/Survey rules, privacy boundaries, or viewport-only map behavior.

## Solution

Deliver Step 3 and Step 6 as separately implemented, tested, documented, and committed units. Reject active Site polygon overlaps only above 1 m² across API and import; identify Surveys stranded by geometry edits; preserve correct outcomes under concurrent Site and Survey writes. Import the supplied extracted UTM shapefile into a separate reference layer with explicit EPSG:32647 transformation and offer bbox-scoped, zoom-dependent GeoJSON. Add accessible Sites, Provinces, and Surveys layer controls; a second working, attributed basemap; authorized Survey points at zoom 12 or for a selected Site; and shareable URLs that restore selected Site and Province/filter state. Preserve existing Step 1–9 behavior and do not add Step 7/8 features.

## User Stories

1. As an admin, I want an active Site creation rejected when its polygon overlaps another active Site by more than 1 m², so that monitored areas remain spatially distinct.
2. As an admin, I want boundary-touching Site polygons accepted, so that neighboring Sites can share an edge.
3. As an admin, I want Site overlaps of 1 m² or less accepted, so that the stated tolerance is honored.
4. As an admin, I want geometry changes checked against other active Sites, so that edits cannot bypass the overlap rule.
5. As an admin, I want name-only Site edits unaffected by spatial checks, so that unrelated changes still work.
6. As an admin, I want Soft-deleted Site geometries ignored as overlap blockers while their codes remain reserved, so that history does not block new areas or lose identity.
7. As an admin, I want an overlapping write to return `409 SITE_OVERLAP` in the established error envelope, so that I can understand and correct it.
8. As an importer, I want the first eligible Site feature in deterministic source order retained and later overlapping features rejected with row and reason, so that an import report explains the result.
9. As an operator, I want repeat Site imports to remain idempotent, so that rerunning an import does not mutate accepted Sites.
10. As an admin, I want simultaneous overlapping Site creations serialized, so that no pair of conflicting writes commits.
11. As an admin, I want a geometry change that strands Surveys beyond 50 m rejected with sorted, lossless Survey IDs, so that I can locate each affected observation.
12. As an admin, I want a rejected geometry change to preserve the Site geometry and version, so that I can safely retry.
13. As an admin, I want concurrent Survey insertion and Site shrink to leave every committed Survey within the allowed distance, so that timing does not violate spatial rules.
14. As an importer, I want imported Survey writes to follow the same Site locking and rollback rules, so that imported observations cannot bypass spatial integrity.
15. As an operator, I want reference polygons separate from operational Sites, so that they do not acquire Site codes, status, or Survey linkage.
16. As an operator, I want the supplied UTM data transformed from explicitly declared EPSG:32647 to WGS84, so that polygons appear in their correct geographic location.
17. As an operator, I want individual reference-data failures reported with source row and reason, so that bad records do not disappear silently.
18. As an operator, I want a repeatable reference import with stable identities, so that reruns do not duplicate the layer.
19. As an operator without the reference dataset, I want ordinary application startup and small-data import to keep working, so that reference data is optional.
20. As a visitor, I want reference polygons queried only in my bbox, so that large source data does not require a nationwide response.
21. As a visitor, I want lower-zoom reference geometry generalized without silently dropping features, so that the map stays useful and responsive.
22. As a visitor, I want zoom 14 and higher to return the original full-detail reference geometry, so that close inspection is accurate.
23. As an API consumer, I want malformed bbox and zoom rejected with a consistent `400` error, so that invalid requests are diagnosable.
24. As an operator, I want measured zoom-10 one-Province requests within 300 ms and 500 KB, so that the reference layer meets its performance target on the supplied data.
25. As a visitor, I want labeled Sites and Provinces visibility controls, so that I can focus on the layers I need.
26. As an authorized Survey reader, I want a labeled Surveys visibility control, so that I can hide points even when eligible to see them.
27. As an authorized Survey reader, I want bbox Survey points at zoom 12 or higher without selecting a Site, so that I can inspect observations in my viewport.
28. As an authorized Survey reader, I want loaded selected-Site Survey points visible below zoom 12, so that selection remains useful at any map scale.
29. As an authorized Survey reader, I want selected-Site points to replace viewport points while selected, so that duplicate points do not appear.
30. As a visitor, I want no protected Survey request or points before sign-in, so that private locations remain private.
31. As a signed-out user, I want protected Survey points removed immediately, so that a later viewer cannot see them.
32. As a map user, I want my layer choices to survive basemap switching, so that controls remain predictable.
33. As a map user, I want at least two functional, attributed basemaps, so that I can choose a useful background.
34. As a map user, I want basemap switching to preserve camera, selection, filters, and overlays, so that I do not lose context.
35. As a map user, I want a failed style switch recoverable without losing my viewport, so that a provider outage does not strand me.
36. As a visitor, I want a link with `site` and `province` to restore the selected Site and Province filter, so that I can share a meaningful view.
37. As a visitor, I want selected filters and search restored when included in a link, so that a shared view matches what its sender saw.
38. As a visitor, I want a linked Site fetched by code even outside the initial bbox, so that the map can fit its geometry without nationwide data.
39. As a visitor, I want a deleted or invalid linked Site handled visibly without selecting another Site, so that a stale link is not misleading.
40. As a visitor, I want direct load, refresh, copied links, and Back/Forward navigation to restore public workspace state, so that links behave like navigation.
41. As a visitor, I want invalid URL parameters ignored safely and credentials absent from the URL, so that sharing a link does not expose secrets or break the page.
42. As a mobile or keyboard user, I want the layer and basemap controls operable at 375 px, so that map controls remain accessible.
43. As an existing user, I want map/table synchronization, viewport-only Site requests, status legend, access rules, and editing workflows preserved, so that the add-ons do not regress established behavior.

## Implementation Decisions

- Treat Site, Survey, Province, and reference feature as distinct concepts. A reference feature is a source polygon used for map context, not an operational Site; it has no Site code, Site status, or Survey association. Existing active Site overlaps are not rewritten retroactively; new Site geometry writes use the new policy. Soft-deleted Site codes stay reserved.
- Keep the flat backend feature layers, application-level Site/Survey coordinator, existing transaction context, Drizzle-first persistence, and parameterized PostGIS expressions. Avoid a generic spatial repository. Implement overlap as `ST_Area(ST_Intersection(... )::geography) > 1` m² after validity checks and spatial-index candidate filtering; touching and exactly 1 m² remain valid.
- Serialize Site geometry check and write in one transaction using a fixed transaction-scoped advisory lock acquired before any Site row lock. Preserve per-Site row locking for Survey writes and geometry edits. Survey-only operations do not acquire the global geometry lock; audit importer and other write paths for reverse lock order and deadlocks.
- Apply overlap validation to Site create, geometry PATCH, and eligible seed Site imports, not name-only PATCH. Keep existing version, Province coverage, validity, authorization, and import-order rules. Report `SITE_OVERLAP` as a stable `409` API code and as a row-specific import rejection.
- Return all offending Survey IDs sorted numerically, as strings to preserve 64-bit precision, under `error.details.surveyIds` for `409 SURVEYS_OUTSIDE`. Continue using a 50 m geography distance test within the locked transaction; never partially update the Site on conflict.
- Use the provided extracted shapefile components (SHP, SHX, DBF) as the reference source. The original ZIP and PRJ are not present. Declare EPSG:32647 explicitly, transform to EPSG:4326, retain original full-detail geometry and provenance, and store stable reference identities in a new versioned table with a GiST index. Implement a separate, rerunnable import command with row-specific rejection reporting; do not add a startup prerequisite or alter source files. Do not claim that ZIP-specific behavior was verified.
- Provide public `GET /reference.geojson?bbox=minLon,minLat,maxLon,maxLat&zoom=N`: bbox and integer zoom are required and validated; query only intersecting reference features; use deterministic, metric-appropriate low-zoom simplification; zoom 14 and higher returns unsimplified geometry. Return a valid WGS84 GeoJSON FeatureCollection and established errors. Do not silently truncate to meet a size target.
- Keep a single MapLibre map, the existing feature-local frontend architecture, same-origin `/api/*` routing, TanStack Query/Zustand responsibilities, and viewport-only Site/Province requests. Three labeled layer toggles control all associated MapLibre layers; toggle intent survives style reloads and overrides automatic Survey eligibility.
- Survey eligibility is enabled toggle AND authorized active role AND (zoom >= 12 OR selected Site). With a selected Site, show only its already-loaded Survey history points; without selection at zoom >=12, fetch protected, bounded bbox points. Never imply loaded history pages cover every Survey. Cancel or disregard stale or unnecessary requests and clear protected points on logout or loss of authorization. The bbox endpoint returns minimal coordinates/identifiers, no private audit fields, with bounded response and role checks documented in `/docs`.
- Keep OpenFreeMap Liberty as the default. Verify a second real, keyless, legally usable basemap and attribution before choosing it. A style reload re-registers existing sources/layers and reapplies current data and visibility without duplicate event handlers. Failed style loads return to the last working style without losing camera state.
- Restore allowlisted, bounded `site`, `province`, `status`, and `q` URL parameters; include optional basemap or camera state only if fully restored and tested. Hydrate before state-to-URL writes; fetch linked Site detail by code, then fit its geometry; do not fetch nationwide Site geometry. Use push history for deliberate selection, replace for rapid filter/camera updates, and restore state on `popstate`. A selected Site remains independent of viewport filters. Never serialize token, role, identity, protected Survey data, or session epoch.
- Maintain separate `step-3:` and `step-6:` acceptance and commits. Update behavior documentation and status only for verified work. Do not claim the reference performance target from an empty bbox or an unrun benchmark.

## Testing Decisions

- Test consumer-visible API responses, imported database state/rejection reports, and actual browser behavior—not repository call counts, internal hook wiring, or source-text patterns. Existing highest seams are real Nest HTTP integration tests against disposable PostGIS, the standalone import command against disposable PostGIS, and Playwright through the running map. Use focused unit tests only for deterministic parsers/state transitions that cannot be covered reliably at those seams. These are the seams established by the accepted Step specifications and existing test fixtures.
- Extend Site and import HTTP/CLI integration fixtures for touching boundaries, 0.99 m², exactly 1 m², >1 m², geometry PATCH, name-only PATCH, Soft-deleted blockers, import order/idempotency, and simultaneous overlapping creates. Assert `409 SITE_OVERLAP`, row-specific `SITE_OVERLAP`, and absence of partial writes.
- Exercise two out-of-distance Surveys, numeric ID ordering and string precision, unchanged geometry/version, and both orderings of concurrent Site shrink versus Survey insert. Include importer Survey writes; verify no deadlock and the final 50 m invariant in real PostGIS. Existing Site create/PATCH and import integration fixtures provide prior art.
- Exercise the actual 20,000-record DBF/SHP source in an isolated reference import, twice; verify location after EPSG:32647-to-4326 transform, provenance, stable IDs, rejects, spatial index, bbox exclusion, full-detail zoom 14 geometry, and invalid bbox/zoom errors. Do not mutate development or production data.
- Benchmark a populated one-Province bbox at zoom 10 through real HTTP: record exact request, dataset row count, runtime hardware, database/cache state, one cold and ten warm runs, response bytes, p50/p95/max, and `EXPLAIN (ANALYZE, BUFFERS)` index evidence. Each claimed compliant measurement must be <=300 ms and <=500 KB; leave acceptance unverified if the actual data/hardware fails.
- Browser-test real MapLibre layer visibility, Survey threshold at zoom 11.99 versus 12, selected Site below threshold, authenticated roles, anonymous/no-request behavior, logout clearance, two provider styles with attribution and overlay/event persistence, direct/deep URL, refresh, copy/new tab, Back/Forward, invalid links, filtering/cancellation, and 375 px keyboard use. Existing Step 6 Playwright workflows and backend Survey integration fixtures are prior art.
- Run narrow backend build/typecheck, targeted unit and isolated PostGIS integration, import twice, frontend lint/typecheck/build and targeted tests, and isolated browser E2E; record actual outcomes. Preserve earlier Step acceptance contracts and report skipped checks without treating them as passing.

## Out of Scope

- Step 7 drawing/editing and Step 8 dashboard/export features; altering Step 9 gateway behavior; vector tiles, Redis, generic GIS query machinery, unbounded Survey or reference reads, public Survey locations, new auth persistence, map-library replacement, data repair/reprojection of existing source files, and a fabricated ZIP or benchmark result.

## Further Notes

- Accepted source specification: `specs/senior-addons-step-3-and-6.md`; roadmap and commit policy: `specs/README.md`. This tracker spec synthesizes those requirements and the user's confirmation that the extracted data in `backend/seed-data/` is the supplied input.
- At synthesis, the source specification was untracked on `dev`; the ZIP was absent and the DBF identified 20,000 records. The supplied extracted components have since been imported on disposable PostGIS. After storing generated projected geometry, a fresh-clone full-Province request measured 297.443 ms cold and 462,901 bytes; the 300 ms cold target has only 2.557 ms headroom, and ZIP-specific behavior remains unverified.
- The prior design prose allowed Site overlap; current `DESIGN.md` records the new >1 m² policy. A reference feature remains distinct from a monitored Site in the project glossary.
