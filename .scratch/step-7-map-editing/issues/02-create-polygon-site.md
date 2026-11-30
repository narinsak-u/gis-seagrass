# 02: Create a Polygon Site

**What to build:** An admin can draw, review, and save a new Polygon Site on the existing map without disturbing ordinary navigation or the public Site browser.

**Blocked by:** 01: Rename a Site.

**Status:** resolved

- [x] Check drawing-library compatibility with the installed MapLibre version before integrating it. Reuse the existing map instance and remove controls/listeners/draft layers on cancel or unmount.
- [x] An explicit draw mode separates draft geometry from persisted Sites, prevents accidental polygon selection while drawing, and offers Cancel/Discard plus confirmation before Save. Navigation works normally outside draw mode.
- [x] The creation request contains only the new immutable Site code, name, and Polygon geometry in WGS84 longitude/latitude order; the server derives Province, area, version, and audit fields.
- [x] Invalid geometry, outside Province coverage, and duplicate reserved codes show server errors without leaving a fake persisted Site or corrupting existing geometry.
- [x] A successful save refreshes active viewport/detail/table reads as appropriate without resetting unrelated filters or camera; non-admin users cannot create Sites.
- [x] Focused tests and an isolated browser workflow prove drawing/cancel/save, real persistence, response parsing, role gate, and unchanged saved state after rejection. Editing controls remain labeled and keyboard operable.

## Answer

Implemented in `6110520`; isolated browser Polygon creation and rejection workflows passed after review correction `4d81431`.
