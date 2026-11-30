# 08: Delete a Survey

**What to build:** An admin permanently deletes a Survey from loaded authorized history only after confirmation, and immediately sees the changed history, points, and Site status.

**Blocked by:** 03: Create a MultiPolygon Site; 04: Edit a Site boundary; 05: Retire a Site. These complete 7B before 7C begins.

**Status:** resolved

- [x] Only admins see Delete Survey for a loaded Survey; cancelling confirmation preserves the Survey and its point.
- [x] Confirmed deletion uses the existing hard-delete operation; its empty success response is handled without trying to parse a Survey body.
- [x] After success, authorized history, selected Site detail/status, current viewport, and loaded Survey points refresh. Deleting the latest or last Survey shows the correct earlier-date or no-data status.
- [x] Show recoverable errors without removing the Survey locally; a `401` affects only the originating session and a `403` does not log out.
- [x] Isolated browser/API checks cover confirmation, cancellation, persistence, status recomputation, and non-admin role gates.

## Answer

Implemented in `d0569bc`; isolated browser deletion, role, confirmation, stale-session, and status workflows passed.
