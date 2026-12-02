# 06 — Meet and document reference performance

**What to build:** A populated one-Province reference viewport at zoom 10 responds within the Senior performance budget, with reproducible measurements rather than an estimate or an empty-box result.

**Blocked by:** 05 — Serve reference geometry by bbox and zoom.

**Status:** ready-for-agent

- [ ] Choose a one-Province bbox containing actual supplied reference features; keep every intersecting feature rather than silently capping or dropping features to hit the budget. Improve the query/generalization strategy if needed.
- [ ] Measure real end-to-end HTTP response time for at least one cold request and ten warm repetitions plus payload bytes; each measurement claimed compliant is <=300 ms and <=500 KB.
- [ ] Record exact request URL, dataset row count, hardware/runtime, database and cache state, cold/warm results, p50/p95/max, payload size, variance, and `EXPLAIN (ANALYZE, BUFFERS)` evidence of spatial-index use in the README.
- [ ] Confirm zoom 14 remains unsimplified after performance work. If the target does not pass on the supplied data/hardware, report it as unverified or failing rather than claiming completion. Commit only verified Step 3 work with `step-3:`.
