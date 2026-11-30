# 04: GeoJSON Export Backend (8B Backend)

**What to build:** Add `GET /exports/sites.geojson?bbox=&province=` to the `exports` module, enforcing at least one spatial/administrative scope (`bbox` or `province`), valid WGS84 `FeatureCollection` output with `PublicSiteSummary` properties, `code ASC` ordering, 2,000-Site pre-serialization cap, Swagger schema, and unit + disposable PostGIS integration tests.

**Blocked by:** 03: CSV Exports Backend (8B Backend).

**Status:** ready-for-agent

- [ ] `GET /exports/sites.geojson?bbox=&province=` is public and requires at least one of `bbox` or `province` (`400 VALIDATION_ERROR` when both are omitted; `400 INVALID_BBOX` on malformed `bbox`; `400 VALIDATION_ERROR` on malformed `province`).
- [ ] Returns a valid GeoJSON `FeatureCollection` of active Sites ordered `code ASC`, preserving `[lon, lat]` WGS84 coordinate order and `PublicSiteSummary` properties (`code`, `name`, `province_code`, `area_rai`, `version`, `siteStatus`) without private/audit fields or Soft-deleted Sites.
- [ ] Enforces the 2,000-Site cap before serialization via `LIMIT 2001`, throwing `EXPORT_LIMIT_EXCEEDED` → HTTP `413` with `{ limit: 2000 }` on overflow without silent truncation.
- [ ] Returns `Content-Type: application/geo+json; charset=utf-8` and safe `Content-Disposition: attachment; filename="..."` attachment headers, documented in Swagger `/docs`.
- [ ] Unit and disposable PostGIS integration tests (`IMPORT_TEST_DATABASE_URL`) pass.
