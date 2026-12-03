"""
startup.py - Production startup script for Render.
Runs migrations (gated by a schema_version table), seeds admin account,
then starts uvicorn.

NOTE: This service is hosted on Render's free tier.
Free-tier web services spin down after 15 minutes of inactivity and take
~30-60 seconds to cold-start. This is a Render platform limitation and
cannot be eliminated on the free tier. Upgrade to a paid instance type
to keep the service always-on.
"""
import sys
import os
import subprocess

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from backend.database import engine
from sqlalchemy import text

# ── Migration version tracking ────────────────────────────────────────────────
# We track applied migrations in a schema_version table so we only run new
# migrations on each deploy rather than replaying every file every startup.

MIGRATION_FILES = [
    ("database/001_initial.sql",                    "001_initial"),
    ("database/002_seed.sql",                       "002_seed"),
    ("database/003_features.sql",                   "003_features"),
    ("database/004_roles.sql",                      "004_roles"),
    ("database/005_attendance.sql",                 "005_attendance"),
    ("database/006_add_isOnsite_to_attendance.sql", "006_isOnsite"),
    ("database/007_remove_rejection_reason.sql",    "007_rejection_reason"),
    ("database/008_drop_otp_tokens.sql",            "008_otp_tokens"),
    ("database/009_drop_site_locations.sql",        "009_site_locations"),
    ("database/010_add_is_coordinator.sql",         "010_coordinator"),
    ("database/011_add_supervisor_grade.sql",       "011_supervisor_grade"),
]

PATCH_VERSIONS = [
    ("patch_institutions",        """CREATE TABLE IF NOT EXISTS institutions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name VARCHAR(255) NOT NULL UNIQUE,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )"""),
    ("patch_institution_id",      "ALTER TABLE users ADD COLUMN IF NOT EXISTS institution_id UUID REFERENCES institutions(id) ON DELETE SET NULL"),
    ("patch_student_id",          "ALTER TABLE users ADD COLUMN IF NOT EXISTS student_id VARCHAR(50)"),
    ("patch_student_id_status",   "ALTER TABLE users ADD COLUMN IF NOT EXISTS student_id_status VARCHAR(20) DEFAULT 'unlinked'"),
    ("patch_avatar_path",         "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path TEXT"),
    ("patch_is_coordinator",      "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_coordinator BOOLEAN NOT NULL DEFAULT FALSE"),
    ("patch_student_id_index",    "CREATE INDEX IF NOT EXISTS idx_users_student_id ON users(student_id)"),
    ("patch_attendance_records",  """CREATE TABLE IF NOT EXISTS attendance_records (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            intern_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            date DATE NOT NULL,
            clock_in_time TIMESTAMPTZ,
            clock_out_time TIMESTAMPTZ,
            clock_in_location TEXT,
            clock_out_location TEXT,
            clock_in_count INTEGER NOT NULL DEFAULT 0,
            is_onsite BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            CONSTRAINT uq_attendance_intern_date UNIQUE (intern_id, date)
        )"""),
    ("patch_weekly_summaries",    """CREATE TABLE IF NOT EXISTS weekly_summaries (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            intern_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            supervisor_id UUID REFERENCES users(id) ON DELETE SET NULL,
            week_start_date DATE NOT NULL,
            week_end_date DATE NOT NULL,
            summary_text TEXT NOT NULL,
            supervisor_feedback TEXT,
            supervisor_grade INTEGER CHECK (supervisor_grade >= 0 AND supervisor_grade <= 10),
            status VARCHAR(20) NOT NULL DEFAULT 'draft',
            submitted_at TIMESTAMPTZ,
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )"""),
    ("patch_password_reset_tokens", """CREATE TABLE IF NOT EXISTS password_reset_tokens (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            token VARCHAR(128) UNIQUE NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            used BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )"""),
    ("patch_clock_in_count",      "ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS clock_in_count INTEGER NOT NULL DEFAULT 0"),
    ("patch_supervisor_grade",    "ALTER TABLE weekly_summaries ADD COLUMN IF NOT EXISTS supervisor_grade INTEGER CHECK (supervisor_grade >= 0 AND supervisor_grade <= 10)"),
]


def _ensure_version_table(conn):
    conn.execute(text("""
        CREATE TABLE IF NOT EXISTS schema_version (
            version_key VARCHAR(128) PRIMARY KEY,
            applied_at  TIMESTAMPTZ DEFAULT NOW()
        )
    """))


def _is_applied(conn, version_key: str) -> bool:
    row = conn.execute(
        text("SELECT 1 FROM schema_version WHERE version_key = :k"),
        {"k": version_key},
    ).fetchone()
    return row is not None


def _mark_applied(conn, version_key: str):
    conn.execute(
        text("INSERT INTO schema_version (version_key) VALUES (:k) ON CONFLICT DO NOTHING"),
        {"k": version_key},
    )


def run_sql(conn, stmt, label=""):
    try:
        conn.execute(text(stmt))
        print(f"  OK: {label or stmt[:60]}")
        return True
    except Exception as e:
        msg = str(e)
        if any(x in msg for x in ["already exists", "duplicate", "does not exist"]):
            print(f"  SKIP: {label or stmt[:60]}")
        else:
            print(f"  ERR: {label or stmt[:60]} => {msg[:80]}")
        return False


def migrate():
    print("\n========================================")
    print("InteLog MIS - Running Migrations")
    print("========================================")

    with engine.begin() as conn:
        _ensure_version_table(conn)

        # SQL file migrations
        for path, version_key in MIGRATION_FILES:
            if _is_applied(conn, version_key):
                print(f"  ALREADY APPLIED: {version_key}")
                continue
            if not os.path.exists(path):
                print(f"  NOT FOUND: {path}")
                continue
            with open(path, "r") as f:
                content = f.read()
            stmts = [s.strip() for s in content.split(";") if s.strip()]
            print(f"\n--- {version_key} ---")
            ok = True
            for stmt in stmts:
                if not run_sql(conn, stmt, stmt[:60]):
                    ok = False
            if ok:
                _mark_applied(conn, version_key)

        # Programmatic patches
        print("\n--- Extra schema patches ---")
        for version_key, stmt in PATCH_VERSIONS:
            if _is_applied(conn, version_key):
                continue
            if run_sql(conn, stmt, version_key):
                _mark_applied(conn, version_key)

    # Admin seed (always idempotent — only creates if missing)
    print("\n--- Admin account ---")
    try:
        from backend.models import User
        from backend.services.auth_service import hash_password
        from backend.database import SessionLocal
        db = SessionLocal()
        try:
            admin = db.query(User).filter(User.email == "admin@mis.local").first()
            if not admin:
                admin = User(
                    email="admin@mis.local",
                    full_name="System Administrator",
                    role="admin",
                    status="active",
                    password_hash=hash_password("Admin@123"),
                )
                db.add(admin)
                db.commit()
                print("  OK: admin@mis.local created (password: Admin@123)")
            else:
                print("  SKIP: admin@mis.local already exists")
        finally:
            db.close()
    except Exception as e:
        print(f"  ERR: admin creation failed: {e}")

    print("\n========================================")
    print("Migrations complete - starting server")
    print("========================================\n")


if __name__ == "__main__":
    migrate()
    # If called with --migrate-only (e.g. from preDeployCommand), stop here.
    if "--migrate-only" in sys.argv:
        print("Migration-only run complete.")
        sys.exit(0)
    # Start uvicorn
    port = os.environ.get("PORT", "8000")
    os.execvp("uvicorn", ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", port])
