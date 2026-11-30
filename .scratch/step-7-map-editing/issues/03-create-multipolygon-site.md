# 03: Create a MultiPolygon Site

**What to build:** An admin can create a Site with disjoint Polygon areas, even when the selected drawing library does not create MultiPolygons directly.

**Blocked by:** 02: Create a Polygon Site.

**Status:** ready-for-agent

- [ ] Provide a safe MultiPolygon creation path using the established drawing experience or a clear alternate input path; inability to edit an existing MultiPolygon does not waive creation support.
- [ ] Preview each draft area as unsaved geometry and allow cancellation and explicit confirmation before Save. Do not silently repair coordinates, rings, or topology.
- [ ] Submit only code, name, and WGS84 MultiPolygon geometry; the persisted response is normalized by the server, which derives Province and area.
- [ ] Invalid, empty, or out-of-coverage MultiPolygons remain unsaved with visible server errors; duplicate codes are rejected visibly.
- [ ] An isolated browser workflow creates and reloads a disjoint MultiPolygon Site and verifies its persisted geometry and computed fields, while focused tests cover the request and response contract.
