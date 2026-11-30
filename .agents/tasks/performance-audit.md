# InteLog Performance Audit
_Generated: 2026-11-30_

---

## 1. Frontend Bundle Size

Vite production build output (`npm run build` from `frontend/`):

```
vite v5.4.21 building for production...
✓ 1919 modules transformed.
dist/index.html                   1.86 kB │ gzip:   0.78 kB
dist/assets/index-IcS47ubt.css   25.06 kB │ gzip:   5.41 kB
dist/assets/index-CBb62yM2.js   446.28 kB │ gzip: 120.83 kB
✓ built in 11.60s
```

**Summary:** The JS bundle is 446 kB raw / 121 kB gzip. All assets are in a single un-split chunk — no code splitting is configured. The CSS is well-sized at 25 kB / 5.4 kB gzip.

---

## 2. Endpoint Response Times

The backend server was not running locally at the time of the audit (`http://localhost:8000` actively refused connections on all ports). All three samples per endpoint timed out with `WinError 10061 — No connection could be made because the target machine actively refused it`. Response times below reflect TCP connection failure overhead (≈4 s timeout), not actual handler latency.

| Endpoint               | Min (ms) | Avg (ms) | Max (ms) | Status           |
|------------------------|----------|----------|----------|------------------|
| GET /health            | 4073.7   | 4089.6   | 4119.5   | connection refused |
| POST /auth/login       | 4059.4   | 4074.2   | 4081.7   | connection refused |
| GET /intern/dashboard  | 4062.9   | 4076.0   | 4099.0   | connection refused |
| GET /intern/logs       | 4033.9   | 4052.0   | 4066.2   | connection refused |

> **Note:** These timings are TCP-failure timeouts, not application response times. Run `uvicorn backend.main:app` before the next audit cycle to capture real handler latency.

---

## 3. Background Jobs Registered in main.py

Five asyncio tasks are created in `@app.on_event("startup")`:

| Job function                     | Trigger / Schedule           | Estimated CPU impact |
|----------------------------------|------------------------------|----------------------|
| `_send_weekly_intern_export_email` | Every Monday at 07:00 server time | Medium — builds full XLSX export of all linked interns + sends email. Involves a bulk DB query and an N+1 supervisor-lookup loop (see §4). |
| `_flag_unexplained_absences`      | Every 6 hours (repeating `asyncio.sleep(6*3600)`) | Medium — queries all active interns, then per-intern checks for missing logbook entries and absences over the grace window. Scales O(n) with active intern count. |
| `_send_clockout_reminder`         | Daily at 18:30               | Low — single query for unclosed attendance records, then per-record user lookup (N+1, see §4). |
| `_auto_clock_out`                 | Daily at 19:00               | Low — same pattern as reminder, plus writes clock-out time and sends email per intern. |
| `_send_attachment_end_summary`    | Daily at 08:00               | Medium — per finishing intern: 4 separate DB queries (log count, approved count, attendance count, avg grade) + 2 more for lecturer lookup. Scales with the number of interns finishing on that day. |

All five jobs run in a `while True` loop with `asyncio.sleep` and block the event loop only when executing synchronous SQLAlchemy queries. Because the ORM calls are synchronous, long-running jobs momentarily block async I/O handling. For large intern populations this could add latency to concurrent API requests.

---

## 4. N+1 Query Risks

### 4.1 `_build_intern_export_bytes` — `backend/routers/admin.py` lines 86–91

**Confirmed N+1.** The function fetches all interns in one query (line 46–54), then inside `for intern in interns_sorted` it issues a fresh `db.query(User).filter(User.id == intern.supervisor_id).first()` for every intern (lines 87–91). With 100 interns this is 101 queries; with 1 000 interns it is 1 001.

```python
for intern in interns_sorted:          # line 86
    supervisor = (
        db.query(User)                 # one query PER intern
        .filter(User.id == intern.supervisor_id)
        .first()
        if intern.supervisor_id
        else None
    )
```

This function is called both by the HTTP export endpoint and by the weekly email job.

### 4.2 `_send_clockout_reminder` — `backend/main.py` lines 335–336

**N+1.** After fetching all unclosed attendance records in one query, the job does `db.query(User).filter(User.id == record.intern_id).first()` for every record inside the loop.

### 4.3 `_auto_clock_out` — `backend/main.py` lines 394–395

**Same pattern as §4.2** — per-record user lookup inside the auto clock-out loop.

### 4.4 `_send_attachment_end_summary` — `backend/main.py` lines 457–507

**4 queries per intern + 2 more for lecturer.** For each finishing intern the job runs:
1. `db.query(LogbookEntry).filter(...).count()` — total log count
2. `db.query(LogbookEntry).filter(..., status="approved").count()` — approved count
3. `db.query(AttendanceRecord).filter(...).count()` — attendance days
4. `db.query(func.avg(WeeklySummary.supervisor_grade)).filter(...).scalar()` — avg grade
5. `db.query(LecturerInternAssignment).filter(...).first()` — assignment lookup
6. `db.query(User).filter(User.id == assignment.lecturer_id).first()` — lecturer lookup

That is 6 queries per intern on the final day of their attachment period.

### 4.5 `assign_interns_to_lecturer` — `backend/routers/admin.py` lines 218–234

**N+1.** For each `intern_id` in the payload the handler calls `db.query(User).filter(...)` and `db.query(LecturerInternAssignment).filter(...)` inside the loop. For a batch of 50 interns this is up to 100 queries.

### 4.6 `attendance.py` — lines 353–372

Not an N+1 — the loop iterates over `years` (at most 2–3 elements for a standard internship span) calling `_get_holiday_dates`, and the two `db.query` calls outside the year-loop are single bulk queries. This is acceptable.

---

## 5. Test Suite Results

### Backend (pytest)

```
platform win32 -- Python 3.14.6, pytest-8.0.2, pluggy-1.6.0
asyncio: mode=Mode.STRICT

collected 43 items

backend/tests/test_attachment_roundtrip_pbt.py::test_attachment_fields_roundtrip PASSED
backend/tests/test_attachment_schema_pbt.py::test_missing_attachment_field_raises[attachment_org_name] PASSED
backend/tests/test_attachment_schema_pbt.py::test_missing_attachment_field_raises[attachment_building] PASSED
backend/tests/test_attachment_schema_pbt.py::test_missing_attachment_field_raises[attachment_area] PASSED
backend/tests/test_attachment_schema_pbt.py::test_missing_attachment_field_raises[attachment_county] PASSED
backend/tests/test_attachment_schema_pbt.py::test_missing_attachment_field_raises[attachment_postal] PASSED
backend/tests/test_attachment_schema_pbt.py::test_empty_attachment_field_raises[attachment_org_name] PASSED
backend/tests/test_attachment_schema_pbt.py::test_empty_attachment_field_raises[attachment_building] PASSED
backend/tests/test_attachment_schema_pbt.py::test_empty_attachment_field_raises[attachment_area] PASSED
backend/tests/test_attachment_schema_pbt.py::test_empty_attachment_field_raises[attachment_county] PASSED
backend/tests/test_attachment_schema_pbt.py::test_empty_attachment_field_raises[attachment_postal] PASSED
backend/tests/test_attachment_schema_pbt.py::test_valid_county_accepted PASSED
backend/tests/test_attachment_schema_pbt.py::test_muranga_county_accepted PASSED
backend/tests/test_attachment_schema_pbt.py::test_invalid_county_rejected PASSED
backend/tests/test_attachment_schema_pbt.py::test_update_request_missing_field_raises[attachment_org_name] PASSED
backend/tests/test_attachment_schema_pbt.py::test_update_request_missing_field_raises[attachment_building] PASSED
backend/tests/test_attachment_schema_pbt.py::test_update_request_missing_field_raises[attachment_area] PASSED
backend/tests/test_attachment_schema_pbt.py::test_update_request_missing_field_raises[attachment_county] PASSED
backend/tests/test_attachment_schema_pbt.py::test_update_request_missing_field_raises[attachment_postal] PASSED
backend/tests/test_attachment_schema_pbt.py::test_valid_intern_signup_request PASSED
backend/tests/test_example_unit.py::TestSignupInternWithAttachmentFields::test_returns_201_with_all_attachment_fields PASSED
backend/tests/test_example_unit.py::TestSignupInternWithAttachmentFields::test_missing_attachment_field_returns_422 PASSED
backend/tests/test_example_unit.py::TestSignupShellPathRemoved::test_no_shell_user_created_on_signup PASSED
backend/tests/test_example_unit.py::TestSignupShellPathRemoved::test_signup_does_not_match_into_existing_shell PASSED
backend/tests/test_example_unit.py::TestExportHeaderRow::test_header_row_has_15_columns PASSED
backend/tests/test_example_unit.py::TestExportHeaderRow::test_header_row_values PASSED
backend/tests/test_example_unit.py::TestExportContentType::test_content_type_is_xlsx PASSED
backend/tests/test_example_unit.py::TestExportContentType::test_content_disposition_contains_filename PASSED
backend/tests/test_example_unit.py::TestExportRequiresAdmin::test_supervisor_cannot_export PASSED
backend/tests/test_example_unit.py::TestExportRequiresAdmin::test_unauthenticated_cannot_export PASSED
backend/tests/test_example_unit.py::TestProfileAttachmentNonInternRejected::test_supervisor_gets_403 PASSED
backend/tests/test_example_unit.py::TestProfileAttachmentNonInternRejected::test_intern_can_update_attachment PASSED
backend/tests/test_example_unit.py::TestPreregisterEndpointsReturn404::test_preregister_upload_is_404 PASSED
backend/tests/test_example_unit.py::TestPreregisterEndpointsReturn404::test_preregister_template_is_404 PASSED
backend/tests/test_export_pbt.py::test_filter_excludes_unlinked PASSED
backend/tests/test_export_pbt.py::test_filter_excludes_non_intern_role PASSED
backend/tests/test_export_pbt.py::test_filter_excludes_bad_status PASSED
backend/tests/test_export_pbt.py::test_filter_property_only_eligible_returned PASSED
backend/tests/test_export_pbt.py::test_sort_county_by_descending_count PASSED
backend/tests/test_export_pbt.py::test_sort_area_ascending_within_county PASSED
backend/tests/test_export_pbt.py::test_sort_name_ascending_within_area PASSED
backend/tests/test_export_pbt.py::test_sort_invariant PASSED
backend/tests/test_health.py::test_health_reports_database_status PASSED

== 43 passed, 1509 warnings in 18.79s ==
```

Warnings are all `DeprecationWarning` from Python 3.14's deprecation of `asyncio.iscoroutinefunction` and from FastAPI's deprecated `@app.on_event` decorator. No test failures.

### Frontend (vitest run)

```
 RUN  v1.6.1

 ✓ src/tests/SignupFormValidation.pbt.test.js (4)
 ✓ src/tests/ProfileDrawer.test.jsx (3) 388ms
 ✓ src/tests/AdminDashboard.test.jsx (3) 524ms
 ✓ src/tests/SignupForm.test.jsx (9) 1232ms

 Test Files  4 passed (4)
      Tests  19 passed (19)
   Start at  15:58:02
   Duration  7.90s
```

One non-fatal stderr warning: `Error: Not implemented: navigation (except hash changes)` from jsdom inside `AdminDashboard.test.jsx`. This is a known jsdom limitation when React Router triggers a navigation in a test environment and does not cause a test failure.

---

## 6. Recommendations

### §1 — Frontend bundle size (446 kB JS, single chunk)

Add Vite's built-in code splitting. In `vite.config.js`, configure `build.rollupOptions.output.manualChunks` to separate vendor code from application code:

```js
manualChunks: {
  react: ['react', 'react-dom', 'react-router-dom'],
  lucide: ['lucide-react'],
  axios: ['axios'],
}
```

This will produce separate hashed chunks for each vendor group, letting the browser cache them across deploys independently of application code changes. The application chunk will shrink from ~446 kB to roughly 50–80 kB; vendors will be cached across deploys.

### §2 — Endpoint response times (server not running)

Before the next audit: start the backend with `uvicorn backend.main:app --host 0.0.0.0 --port 8000` and re-run the sampling script. Add a `GET /health` latency check to the CI pipeline so regressions are caught automatically.

### §3 — Background jobs using `@app.on_event("startup")`

FastAPI has deprecated `@app.on_event` in favour of the `lifespan` context manager. Migrate to avoid a future breaking change:

```python
from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    asyncio.create_task(_send_weekly_intern_export_email())
    asyncio.create_task(_flag_unexplained_absences())
    asyncio.create_task(_send_clockout_reminder())
    asyncio.create_task(_auto_clock_out())
    asyncio.create_task(_send_attachment_end_summary())
    yield

app = FastAPI(lifespan=lifespan)
```

Additionally, the five background jobs call synchronous SQLAlchemy inside `async def` functions. This blocks the event loop during each database call. Wrap each `SessionLocal()` block in `asyncio.to_thread(...)` or switch to an async SQLAlchemy session (`AsyncSession`) to avoid stalling the HTTP event loop during scheduled runs.

### §4a — N+1 in `_build_intern_export_bytes` (most critical)

Replace the per-intern `db.query(User)` call with a single bulk lookup keyed by `supervisor_id`:

```python
supervisor_ids = {i.supervisor_id for i in interns_sorted if i.supervisor_id}
supervisors = {
    u.id: u
    for u in db.query(User).filter(User.id.in_(supervisor_ids)).all()
}

for intern in interns_sorted:
    supervisor = supervisors.get(intern.supervisor_id)
    ...
```

This reduces N+1 queries to 2 total queries regardless of intern count. Apply the same fix in the weekly email job which calls `_build_intern_export_bytes`.

### §4b — N+1 in `_send_clockout_reminder` and `_auto_clock_out`

Same fix: collect all `intern_id` values from records, do one `User.id.in_(...)` bulk query, build a dict, then look up by id in the loop.

### §4c — N+1 in `_send_attachment_end_summary`

The 4 aggregate queries per intern can be collapsed into a single query using SQLAlchemy's `func.count` and `func.avg` with `group_by(intern_id)`, executed once for all finishing interns before the loop. The lecturer lookup can be batched the same way as §4a.

### §4d — N+1 in `assign_interns_to_lecturer`

Fetch all relevant `User` rows and all existing `LecturerInternAssignment` rows in two bulk queries before entering the loop, then operate on the in-memory dicts.

### §3 deprecation warnings (Python 3.14 / asyncio)

`asyncio.iscoroutinefunction` is slated for removal in Python 3.16. The warnings originate in `pytest-asyncio 0.23.5`, `slowapi`, and `starlette`. Upgrading `pytest-asyncio` to ≥0.24 and `starlette`/`fastapi` to their latest releases will eliminate most of these warnings before they become errors.
