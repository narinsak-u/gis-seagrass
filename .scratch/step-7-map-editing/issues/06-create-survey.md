# 06: Create a Survey

**What to build:** An admin records a new dated Survey for an active Site using a map point or accessible coordinate entry, then sees the resulting Site status and authorized history.

**Blocked by:** 03: Create a MultiPolygon Site; 04: Edit a Site boundary; 05: Retire a Site. These complete 7B before 7C begins.

**Status:** ready-for-agent

- [ ] Only admins can open Survey creation; map-click placement uses an explicit mode, and accessible longitude/latitude entry remains available.
- [ ] Collect a real surveyed date, finite WGS84 coordinates, cover from 0–100 with no more than two decimals, optional note, and species codes; an empty species list is valid. Do not hard-code a species catalog or add a catalog endpoint.
- [ ] Submit an authorized Site-scoped Survey creation request with the in-memory token and parse the write response including Site status.
- [ ] Show server errors for a future Thailand date, unknown species, excessive cover precision, or a point beyond 50 meters from the Site. No rejected draft appears as persisted.
- [ ] On success refresh Site detail/status, current viewport, and authorized Survey history; map points show only loaded pages and disappear on logout/account change. Stale requests do not affect a newer session.
- [ ] Focused validation/response/cache tests and an isolated browser workflow demonstrate creation and the refreshed read experience.
