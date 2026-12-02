# 01 — Reject overlapping Site creation and import

**What to build:** An admin creating a Site and an operator importing seed Sites receive the same spatial-integrity rule: later active Site polygons with more than 1 m² of shared interior are rejected, including under concurrent requests. Earlier accepted import features win; the rejection report identifies later source rows.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] `POST /sites` returns `409 SITE_OVERLAP` in the established error envelope only when overlap with another active Site exceeds 1 m²; boundary touching, 0.99 m², and exactly 1 m² remain accepted.
- [ ] Soft-deleted Site geometries do not block a new code, but their own Site codes remain reserved. Existing geometry validity, Province coverage, authorization, and normal create responses remain unchanged.
- [ ] Seed Site import rejects later overlapping eligible features in deterministic input order with source row and `SITE_OVERLAP` in its report; existing active Sites block imports, and repeat imports remain idempotent.
- [ ] Check and insert serialize in one transaction using a transaction-scoped geometry-write lock; the lock precedes any participating Site row lock. Two simultaneous overlapping creates commit at most one Site and return `409` for the other, not a database error.
- [ ] Disposable-PostGIS HTTP and importer integration tests exercise boundaries, row reporting, import twice, and concurrency. Document the geometry lock order when behavior is verified; commit the verified Step 3 unit with `step-3:`.
