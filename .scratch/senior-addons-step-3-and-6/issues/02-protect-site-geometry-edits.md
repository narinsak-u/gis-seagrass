# 02 — Protect Site geometry edits

**What to build:** An admin editing a Site boundary cannot create a new overlap above 1 m²; edits that only change a name remain independent of the global geometry-write lock and spatial policy. Existing Site version and Survey distance rules still apply.

**Blocked by:** 01 — Reject overlapping Site creation and import.

**Status:** ready-for-agent

- [ ] Geometry `PATCH /sites/:code` rejects intersection area above 1 m² with another active Site as `409 SITE_OVERLAP`; touching and overlaps up to and including 1 m² succeed; the Site itself and Soft-deleted Sites are excluded as blockers.
- [ ] Geometry edit acquires the same transaction-scoped geometry-write lock before the target Site row lock and checks overlap before committing. Conflicts leave geometry and version unchanged.
- [ ] Name-only PATCH does not acquire the global geometry lock or fail merely because an existing Site overlaps; optimistic version conflicts retain their current response.
- [ ] Disposable-PostGIS HTTP integration tests exercise geometry PATCH, name-only PATCH, Soft-deleted blockers, version behavior, and the previously accepted create/import paths. Commit the verified Step 3 unit with `step-3:`.
