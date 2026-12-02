# 05 — Serve reference geometry by bbox and zoom

**What to build:** A visitor requests only reference features intersecting a WGS84 viewport. Lower zooms receive generalized polygons; zoom 14 and higher receive stored full-detail geometry.

**Blocked by:** 04 — Import UTM reference features.

**Status:** ready-for-agent

- [ ] Public `GET /reference.geojson` requires a valid lon/lat bbox and integer zoom within a documented supported range; malformed or missing values receive `400` in the shared error envelope.
- [ ] The query filters candidates through the reference spatial index; GeoJSON is a valid FeatureCollection with WGS84 `[lon, lat]` coordinates and includes only bbox-intersecting features.
- [ ] Zoom below 14 applies deterministic metric-appropriate topology-preserving generalization without silent feature truncation; zoom 14 and above returns original unsimplified geometry.
- [ ] Disposable-PostGIS HTTP integration tests verify bbox inclusion/exclusion, coordinate order, malformed parameters, and geometric equality of full-detail responses. Document the endpoint and commit the verified Step 3 unit with `step-3:`.
