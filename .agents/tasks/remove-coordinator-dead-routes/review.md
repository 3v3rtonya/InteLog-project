# Review: remove-coordinator-dead-routes

**Commit reviewed:** `72440af` — "chore: remove dead coordinator routes — school overview, allocate-interns, duplicate pending-approvals, school logs (backend cleanup after 71a1838)"  
**Verdict:** CHANGES_REQUESTED — one blocker found.

---

## Evidence summary

### Syntax / build checks (from commit message)
- `python -m py_compile main.py` → exit 0
- `python -m py_compile dependencies.py` → exit 0
- `python -m py_compile routers/admin.py` → exit 0
- `npm run build` → 1914 modules, 0 errors, 4.65 s  

All pass. Build evidence is present and accepted.

---

## Rule 1 — No orphaned backend routes for coordinator school overview, allocate-interns, school logs, duplicate pending approvals

**PASS.**

`backend/routers/coordinator.py` is deleted (confirmed: `Test-Path` returns `False`). All six routes it contained (`GET /coordinator/stats`, `GET /coordinator/users`, `GET /coordinator/pending`, `POST /coordinator/approve/{id}`, `POST /coordinator/assign-intern`, `GET /coordinator/logs`) are gone. No other router file exposes these paths.

---

## Rule 2 — 5 kept lecturer routes are registered with intact controllers

**PASS.**

`frontend/src/components/Sidebar.jsx` `LECTURER_LINKS` (confirmed by file read):

| # | Label | Route |
|---|-------|-------|
| 1 | Dashboard | `/lecturer/dashboard` |
| 2 | My Cohort | `/lecturer/interns` |
| 3 | Pending Approvals | `/lecturer/pending-links` |
| 4 | Cohort Logs | `/lecturer/logs` |
| 5 | Weekly Summaries | `/lecturer/weekly-summaries` |

All five protected routes are present in `App.jsx` (lines 202–205 and 214). The corresponding controllers (`LecturerDashboard`, `LecturerInternList`, `LecturerPendingLinks`, `LecturerLogsView`, `WeeklySummaryList`) are all imported and not deleted. Backend lecturer routes verified in `backend/routers/lecturer.py` (dashboard, my-interns, pending-links, logs, approve-link) and `backend/routers/weekly_summary.py` (`GET /lecturer/weekly-summaries`).

---

## Rule 3 — Admin routes untouched

**PASS.**

`backend/routers/admin.py` is not modified in this commit (confirmed by diff stat). All admin routes (`/admin/dashboard`, `/admin/pending`, `/admin/users`, `/admin/logs`, `/admin/flagged`, `/admin/weekly-summaries`) are present in `App.jsx` and in `ADMIN_LINKS` in `Sidebar.jsx`.

---

## Rule 4 — No dangling imports in route files or app entry point

**PASS for coordinator.** `main.py` no longer imports or registers `coordinator.router` (confirmed by file read and grep). `dependencies.py` no longer contains `get_current_admin_or_coordinator` (confirmed by file read and grep). `frontend/src/services/api.js` no longer exports the six coordinator API functions (confirmed); only `apiPromoteCoordinator` and `apiDemoteCoordinator` remain, pointing to `/admin/users/{id}/promote-coordinator` and `/admin/users/{id}/demote-coordinator` — both are valid admin endpoints. `App.jsx` imports for `CoordinatorDashboard`, `CoordinatorAllocatePage`, `CoordinatorPendingPage`, and `CoordinatorLogsView` are removed and those files are deleted.

**HolidayManager note (not a blocker for Rule 4):** `HolidayManager.jsx` still exists on disk; its import was removed from `App.jsx` without deleting the file. This is not a dangling import — the import was removed and the file remains. No runtime error results.

---

## Rule 5 — Syntax check passed

**PASS.** See build evidence above.

---

## Cross-check: nothing shared with admin/intern/supervisor was deleted

**FAIL — BLOCKER.**

Commit 72440af removes the supervisor's "Non-Working Days" calendar link and its corresponding frontend route from `App.jsx`:

- **Sidebar.jsx diff (this commit):** Removes `{ to: '/supervisor/calendar', label: 'Non-Working Days', icon: <Calendar size={20} /> }` from `SUPERVISOR_LINKS` and removes the `Calendar` icon import.
- **App.jsx diff (this commit):** Removes the import of `HolidayManager` and the route `<Route path="/supervisor/calendar" element={<ProtectedRoute roles={['supervisor']}><AppLayout><HolidayManager /></AppLayout></ProtectedRoute>} />`.

The task scope is exclusively: remove coordinator backend routes (school overview, allocate-interns, duplicate pending approvals, school logs). The supervisor Non-Working Days page is not a coordinator feature. Its removal is unauthorized scope creep.

**User-visible consequence:** Supervisors who previously used the Non-Working Days page can no longer access it. The URL `/supervisor/calendar` now redirects to `/` with a "not found" fallback route. The `HolidayManager.jsx` component file still exists but is unreachable through the app.

**Required correction:** Restore the supervisor calendar sidebar link in `SUPERVISOR_LINKS`, restore the `HolidayManager` import in `App.jsx`, and restore the `<Route path="/supervisor/calendar" ...>` route in `App.jsx`. Also restore the `Calendar` import in `Sidebar.jsx`. These changes were not asked for and removing them is not safe without a separate explicit task.

---

## Summary

| Rule | Status |
|------|--------|
| 1 — No orphaned coordinator backend routes | PASS |
| 2 — 5 kept lecturer routes intact | PASS |
| 3 — Admin routes untouched | PASS |
| 4 — No dangling imports | PASS |
| 5 — Syntax check passed | PASS |
| Cross-check: supervisor routes untouched | **FAIL** |
