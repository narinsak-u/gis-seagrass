# 07 — Control map layer visibility

**What to build:** Map users can show or hide Sites, Provinces, and authorized selected-Site Survey points through an accessible layer list; visibility changes the actual MapLibre layers, not just panel presentation.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] Labeled, keyboard-operable Sites, Provinces, and Surveys toggles work at desktop and 375 px without horizontal overflow. Sites and Provinces are on by default; Survey toggle intent is independent of eligibility and explicit hiding wins.
- [ ] Each toggle applies `layout.visibility` to every associated map layer, including fills, outlines, boundaries, point symbols, and halos; status legend and current map/table behavior remain correct.
- [ ] For authorized users with a selected Site, its already-loaded Survey history pages supply visible points even below zoom 12; these points are not represented as complete history. Anonymous users have no protected points or requests and receive a sign-in/unavailable hint.
- [ ] Visibility choices survive ordinary map updates; loss of authorization clears protected points. Focused workspace/browser tests cover actual layer visibility, selected Site behavior, mobile layout, and keyboard interaction. Commit the verified Step 6 unit with `step-6:`.
