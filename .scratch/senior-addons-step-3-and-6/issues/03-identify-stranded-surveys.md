# 03 — Identify stranded Surveys

**What to build:** When an admin shrinks a Site boundary, the rejection names every Survey that would lie more than 50 m away. Concurrent Site edits, Survey writes, and imported Surveys cannot leave an invalid committed Site–Survey combination.

**Blocked by:** 02 — Protect Site geometry edits.

**Status:** ready-for-agent

- [ ] A geometry PATCH stranding two or more Surveys returns `409 SURVEYS_OUTSIDE` with `error.details.surveyIds` sorted by numeric ID, without duplicates; IDs are strings preserving 64-bit precision.
- [ ] A rejected edit preserves Site geometry and version. Geometry edits hold the geometry advisory lock then the Site row lock; Survey-only writes acquire the Site row lock before checking distance, without acquiring the geometry advisory lock.
- [ ] Imported Survey writes follow the same per-Site locking and rollback rules. No opposite lock ordering or deadlock remains across participating paths.
- [ ] Disposable-PostGIS integration tests run concurrent Survey insert versus Site shrink in both orderings and assert the 50 m invariant, expected conflict responses, and no deadlock; importer concurrency is covered. Document exact lock ordering and commit the verified Step 3 unit with `step-3:`.
