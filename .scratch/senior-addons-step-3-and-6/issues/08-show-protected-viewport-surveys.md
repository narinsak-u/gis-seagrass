# 08 — Show protected viewport Surveys

**What to build:** Authorized users see Survey points in the current viewport at zoom 12 or higher without selecting a Site; below zoom 12 they see only eligible selected-Site points. Private Survey locations never leak to anonymous or signed-out users.

**Blocked by:** 07 — Control map layer visibility.

**Status:** ready-for-agent

- [ ] A bounded bbox Survey GeoJSON read validates WGS84 bounds, requires active viewer/editor/admin authorization, returns only minimal point identity/geometry, excludes private notes/audit data, and documents the endpoint in `/docs`.
- [ ] At zoom 11.99 with no Site selected, no protected viewport Survey request occurs and no points appear; at zoom 12, an authorized user sees bbox points. Disabling the Surveys toggle suppresses unnecessary reads and rendering.
- [ ] With a selected Site, only already-loaded selected-Site Survey pages supply points, avoiding duplicates with viewport data; change of Site, logout, or lost authorization clears stale points and cancels/ignores obsolete responses.
- [ ] Disposable-PostGIS authorization/bbox tests and browser map tests cover threshold, scopes, response limits, privacy, cancellation, and map/list regressions. Commit the verified Step 6 unit with `step-6:`.
