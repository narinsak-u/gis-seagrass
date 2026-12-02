# 09 — Switch attributed basemaps

**What to build:** Map users choose between OpenFreeMap Liberty and a second verified, legally usable, attributed style without losing their current camera, selected Site, overlays, filters, Survey points, or layer choices.

**Blocked by:** 07 — Control map layer visibility.

**Status:** ready-for-agent

- [ ] A named, keyboard-operable selector offers at least two reachable styles; the second style's URL, licensing, attribution, availability, and request limits are verified before use. Liberty remains the default.
- [ ] Switching uses the existing single MapLibre instance, preserves center, zoom, pitch/bearing, selection, filters, Survey points and visibility toggles, and retains provider/OSM/OpenMapTiles attribution.
- [ ] Style loading re-registers all Site, Province, and Survey sources/layers and reapplies current data/selection/visibility without duplicate event handlers or lost Survey popup behavior. Listener and popup cleanup remains correct on unmount.
- [ ] A failed style load has a recoverable fallback to the last working style without moving the viewport. Browser tests cover both real styles, attribution, overlays, no duplicate handlers, failure recovery, keyboard use, and 375 px layout. Commit the verified Step 6 unit with `step-6:`.
