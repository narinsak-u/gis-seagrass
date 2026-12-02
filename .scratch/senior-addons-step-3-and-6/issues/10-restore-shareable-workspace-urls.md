# 10 — Restore shareable workspace URLs

**What to build:** A visitor opening a shared workspace URL sees the intended Site, Province, status filter, and search; refresh and browser Back/Forward restore that public state without losing viewport-only behavior or revealing private data.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] Strictly allowlisted, bounded `site`, `province`, `status`, and `q` parameters hydrate workspace state before initial state-to-URL writes. Optional basemap/camera parameters are omitted unless implemented and tested end to end.
- [ ] Direct load of `?site=TRG-001&province=92` fetches the Site detail by code and fits its geometry even when outside the first bbox; Province and other filters restore independently of Site selection, without a nationwide GeoJSON request.
- [ ] Deliberate selection supports Back/Forward with `pushState`; rapid filter or camera updates use canonicalized `replaceState` rather than filling history. `popstate` restores state without URL–store–map feedback loops.
- [ ] A deleted/invalid Site produces a recoverable not-found state rather than silently selecting another Site. Malformed URL values do not crash or inject content, and URLs never include tokens, role, identity, protected Survey content, or session epoch.
- [ ] Browser tests cover direct link, refresh, copy/open in new tab, Back/Forward, invalid values, selection outside initial bbox, 375 px and keyboard use, and viewport/filter/table synchronization. Document the verified URL contract and commit the Step 6 unit with `step-6:`.
