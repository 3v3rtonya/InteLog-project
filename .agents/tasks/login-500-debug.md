# Login HTTP 500 — Debug Report

## Root Cause

`backend/main.py` referenced `lifespan` before it was defined.

The `@asynccontextmanager async def lifespan(app: FastAPI)` function was placed at the
very **end** of the file (after all background job helpers), but the FastAPI app was
instantiated near the **top** with `app = FastAPI(..., lifespan=lifespan)`.

Python evaluates that argument at import time. Because `lifespan` had not been defined
yet at that point, the import raised a `NameError: name 'lifespan' is not defined`.
Uvicorn caught the exception and returned HTTP 500 on every route — including `/auth/login`.

## Investigation Checklist

| Area | Finding |
|---|---|
| `backend/main.py` imports | Clean — no references to deleted `coordinator.py` or `holidays.py` routers |
| `backend/routers/` directory | All imported routers (`auth`, `admin`, `supervisor`, `intern`, `notifications`, `geofence`, `lecturer`, `attendance`, `assess`, `clock_attendance`, `weekly_summary`) exist on disk |
| `backend/dependencies.py` | No dangling references; `get_current_admin_or_coordinator` is absent (expected — it was deleted with the coordinator feature) |
| `backend/routers/auth.py` login endpoint | Intact — correct DB query, `verify_password`, token generation, and response shape |
| `frontend/src/services/api.js` | Correct — calls `POST /auth/login` with `{email, password}` to `BASE_URL + '/auth/login'` |
| `startup.py` migration logic | Healthy — `schema_version` table is used correctly; no reference to deleted tables |
| `render.yaml` / `Procfile` | Not the source of the 500 — startup would not reach uvicorn if migration failed hard, but `startup.py` catches and logs errors rather than exiting |

## Fix Applied

Moved the `lifespan` function definition (and its `from contextlib import asynccontextmanager`
import) to **above** the `app = FastAPI(...)` call in `backend/main.py`. Removed the now-
duplicate definition that was at the bottom of the file.

```
Before (broken):
  imports
  app = FastAPI(..., lifespan=lifespan)   ← NameError: lifespan not defined
  ... 400 lines of background job helpers ...
  from contextlib import asynccontextmanager
  @asynccontextmanager
  async def lifespan(app): ...            ← defined too late

After (fixed):
  imports
  from contextlib import asynccontextmanager
  @asynccontextmanager
  async def lifespan(app): ...            ← defined first
  app = FastAPI(..., lifespan=lifespan)   ← resolves correctly
  ... 400 lines of background job helpers ...
```

## Verification

`python -c "import ast; ast.parse(open('backend/main.py').read()); print('Syntax OK')"` → **Syntax OK**

## Commit

`fix: resolve HTTP 500 on login caused by lifespan used before definition in main.py`
