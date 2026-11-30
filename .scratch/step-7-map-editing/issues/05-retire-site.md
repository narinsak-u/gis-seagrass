# 05: Retire a Site

**What to build:** An admin can deliberately retire a Site with no linked Surveys; a Site that has Surveys stays active with a clear explanation.

**Blocked by:** 01: Rename a Site.

**Status:** resolved

- [x] Only admins see Retire Site; an explicit confirmation precedes the existing soft-delete operation, and cancellation changes nothing.
- [x] `SITE_HAS_SURVEYS` leaves the Site selected and shows the reason for rejection. A failed request never makes the Site disappear locally.
- [x] Success removes the retired Site from active map, table, and detail reads, clears its selection, and preserves unrelated filters and camera. Its code remains reserved.
- [x] A `401` applies only to the request's token/session epoch, while `403` displays forbidden without logging out; stale completions cannot alter a newer session.
- [x] Isolated browser/API checks cover confirmed success, rejection with linked Surveys, cancellation, and the non-admin role gate.

## Answer

Implemented in `d58a014` with Site-scoped feedback correction `4d81431`; isolated retirement browser workflows passed.
