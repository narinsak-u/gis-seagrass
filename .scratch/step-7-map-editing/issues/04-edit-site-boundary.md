# 04: Edit a Site boundary

**What to build:** An admin can preview and save a supported Site boundary change with version protection, while unsafe edits leave the persisted Site untouched.

**Blocked by:** 02: Create a Polygon Site.

**Status:** resolved

- [x] Boundary editing uses an explicit mode and separate draft, with Cancel/Discard and confirmation before Save; normal map selection/navigation resumes afterward without recreating the map.
- [x] Load current Site detail/version before editing and include that version with Polygon or supported MultiPolygon geometry on Save. Existing geometry types the tool cannot safely edit are read-only, never converted implicitly.
- [x] Show `VERSION_CONFLICT`, `INVALID_GEOMETRY`, `OUTSIDE_COVERAGE`, and `SURVEYS_OUTSIDE` without silent retry or repair. A rejected change preserves the persisted boundary and linked Survey points.
- [x] A successful edit refreshes selected detail and active viewport/table while preserving camera, selection, and filters; drawing controls and listeners are cleaned up on cancellation or unmount.
- [x] Focused and isolated browser/PostGIS-backed checks demonstrate saved geometry, stale-version rejection, and the inclusive 50-meter geography rule for linked Surveys.

## Answer

Implemented in `7260d8f` and `4d81431`; keyboard/pointer boundary editing passed isolated browser checks, with version and inclusive 50-meter rules passing disposable PostGIS integration.
