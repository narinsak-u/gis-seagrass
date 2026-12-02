# 04 — Import UTM reference features

**What to build:** Operators can separately load the supplied reference polygons into an indexed layer, correctly located in WGS84, without turning them into operational Sites or making normal startup depend on this data.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] A new versioned reference table holds stable feature identities, source provenance, original full-detail polygons transformed from explicitly declared EPSG:32647 to EPSG:4326, and a GiST spatial index; previously applied migrations remain unchanged.
- [ ] A separate command reads the supplied extracted SHP, SHX, and DBF components in source order. The original ZIP and PRJ are absent; source files remain unmodified and ZIP-specific behavior is not claimed as verified.
- [ ] Per-record invalid geometry or source failures produce row-specific reasons instead of disappearing silently; rerunning the import is conflict-safe, idempotent, and does not overwrite operational Sites, Surveys, or Provinces.
- [ ] Existing startup and small-data seed import work when reference data is not supplied. Disposable-PostGIS tests verify known transformed locations, provenance, indexing, rejection reporting, and import twice using the supplied source. Commit the verified Step 3 unit with `step-3:`.
