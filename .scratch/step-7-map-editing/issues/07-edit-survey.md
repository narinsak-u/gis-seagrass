# 07: Edit a Survey

**What to build:** An admin corrects a Survey already present in loaded authorized history, with an updated Site assessment and map point where appropriate.

**Blocked by:** 03: Create a MultiPolygon Site; 04: Edit a Site boundary; 05: Retire a Site. These complete 7B before 7C begins.

**Status:** resolved

- [x] Only admins can edit a Survey selected from loaded history; existing date, cover, species codes, note, and coordinates are available without implying that unloaded pages are on the map.
- [x] Allow partial updates. Longitude and latitude are submitted together when moving a point; omitted fields stay unchanged, and an explicit null note clears it.
- [x] Validate date, cover range/precision, and species-code input in the form; an empty species list is valid. Show server rejection for unknown species or a point beyond 50 meters without corrupting saved data.
- [x] Parse the Survey write response and refresh authorized history, Site detail/status, viewport, and loaded points after a successful edit; handle `401` for only its original session and show `403` without logout.
- [x] Focused tests cover request/response shape, validation and cache refresh; an isolated browser workflow verifies a persisted edit and the corresponding Site status and point updates.

## Answer

Implemented in `32da32d`, `438d115`, and `4d81431`; partial/one-axis requests, validation, status and point refresh passed focused and browser checks.
