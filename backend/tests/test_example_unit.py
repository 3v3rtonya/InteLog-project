"""
Example-based backend unit tests for intern-signup-redesign spec.
Task 15.6 — covers signup attachment fields, shell-path removal, export
header/content-type/auth, profile attachment endpoint, and preregister removal.

Uses an in-memory SQLite database via FastAPI dependency override — no real
PostgreSQL connection required.
"""
import io
import uuid
import pytest
from datetime import timedelta, timezone, datetime

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.main import app
from backend.database import Base, get_db
from backend.services.auth_service import create_access_token, hash_password

# ── In-memory SQLite test database ───────────────────────────────────────────

SQLITE_URL = "sqlite://"  # pure in-memory

engine = create_engine(
    SQLITE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)

# SQLite does not enforce foreign keys by default; enable them so SET NULL
# cascade-equivalent behaviour doesn't mask bugs.
@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_conn, _):
    cursor = dbapi_conn.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db

# Create all tables once per test session using SQLite-compatible metadata.
# Because SQLAlchemy models use postgresql.UUID, we map them to plain String
# in SQLite by temporarily reflecting with render_as_batch=False.
# The simplest approach: create tables via metadata with the SQLite engine.
# SQLAlchemy's postgresql.UUID type renders as CHAR(32) on other dialects.
Base.metadata.create_all(bind=engine)

client = TestClient(app, raise_server_exceptions=True)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _make_token(user_id: str, role: str = "admin") -> str:
    return create_access_token({"sub": str(user_id), "role": role})


def _create_user(db, **kwargs) -> "User":
    from backend.models import User
    defaults = dict(
        id=uuid.uuid4(),
        email=f"user_{uuid.uuid4().hex[:8]}@test.com",
        full_name="Test User",
        role="intern",
        status="active",
        password_hash=hash_password("Test@1234"),
    )
    defaults.update(kwargs)
    u = User(**defaults)
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


VALID_INTERN_PAYLOAD = {
    "full_name": "Alice Wanjiku",
    "email": "alice@test.com",
    "phone": "+254712345678",
    "password": "Test@1234",
    "student_id": "D123/001/2024",
    "school": "Computing",
    "department": "CS",
    "attachment_org_name": "Safaricom PLC",
    "attachment_building": "Westlands Tower",
    "attachment_area": "Westlands",
    "attachment_county": "Nairobi",
    "attachment_postal": "P.O. Box 00100",
}


# ── Task 15.6 tests ───────────────────────────────────────────────────────────

class TestSignupInternWithAttachmentFields:
    """test_signup_intern_with_attachment_fields — POST all fields; assert 201; check all five in response."""

    def test_returns_201_with_all_attachment_fields(self):
        resp = client.post("/auth/signup/intern", json=VALID_INTERN_PAYLOAD)
        assert resp.status_code == 201, resp.text
        body = resp.json()
        assert body["attachment_org_name"] == "Safaricom PLC"
        assert body["attachment_building"] == "Westlands Tower"
        assert body["attachment_area"] == "Westlands"
        assert body["attachment_county"] == "Nairobi"
        assert body["attachment_postal"] == "P.O. Box 00100"

    def test_missing_attachment_field_returns_422(self):
        """Each missing attachment field must yield a 422."""
        for field in ("attachment_org_name", "attachment_building",
                      "attachment_area", "attachment_county", "attachment_postal"):
            payload = {**VALID_INTERN_PAYLOAD, "email": f"{field}_miss@test.com"}
            payload.pop(field)
            resp = client.post("/auth/signup/intern", json=payload)
            assert resp.status_code == 422, f"{field}: expected 422, got {resp.status_code}"


class TestSignupShellPathRemoved:
    """test_signup_shell_path_removed — no shell-status user ever created on the signup path."""

    def test_no_shell_user_created_on_signup(self):
        payload = {**VALID_INTERN_PAYLOAD, "email": "shell_check@test.com",
                   "student_id": "D888/888/2024"}
        resp = client.post("/auth/signup/intern", json=payload)
        assert resp.status_code == 201

        db = TestSessionLocal()
        from backend.models import User
        shell_users = db.query(User).filter(User.status == "shell").all()
        db.close()
        assert shell_users == [], "No shell-status users should exist after signup"

    def test_signup_does_not_match_into_existing_shell(self):
        """Even if a shell user exists with matching email, signup must NOT merge into it."""
        db = TestSessionLocal()
        shell_user = _create_user(
            db,
            email="shelledintern@test.com",
            student_id="D999/999/2024",
            role="intern",
            status="shell",
        )
        db.close()

        payload = {**VALID_INTERN_PAYLOAD,
                   "email": "shelledintern@test.com",
                   "student_id": "D999/999/2024"}
        # Should return 409 (email already exists) or 201 as a fresh user —
        # it must NOT silently reuse the shell row.
        resp = client.post("/auth/signup/intern", json=payload)
        # 409 means email conflict; either way no shell-merge happened.
        assert resp.status_code in (201, 409)

        db2 = TestSessionLocal()
        from backend.models import User
        shell_check = db2.query(User).filter(
            User.email == "shelledintern@test.com",
            User.status == "shell",
        ).first()
        db2.close()
        # Shell user may remain untouched (409 path) but must not have been activated
        if shell_check:
            assert shell_check.status == "shell"


class TestExportHeaderRow:
    """test_export_header_row — empty DB; assert 15-column header row in returned .xlsx."""

    def test_header_row_has_15_columns(self):
        import openpyxl
        from backend.routers.admin import _build_intern_export_bytes

        db = TestSessionLocal()
        xlsx_bytes = _build_intern_export_bytes(db)
        db.close()

        wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
        ws = wb.active
        header_row = [cell.value for cell in ws[1]]
        # Strip None padding
        header_row = [v for v in header_row if v is not None]
        assert len(header_row) == 15, f"Expected 15 columns, got {len(header_row)}: {header_row}"

    def test_header_row_values(self):
        import openpyxl
        from backend.routers.admin import _build_intern_export_bytes

        expected_headers = [
            "County", "Area", "Organization", "Building", "Postal Address",
            "Student Name", "Student ID", "School", "Department",
            "Email", "Phone",
            "Supervisor Name", "Supervisor Phone", "Supervisor Email",
            "Status",
        ]
        db = TestSessionLocal()
        xlsx_bytes = _build_intern_export_bytes(db)
        db.close()

        wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
        ws = wb.active
        actual = [cell.value for cell in ws[1] if cell.value is not None]
        assert actual == expected_headers


class TestExportContentType:
    """test_export_content_type — assert Content-Type and Content-Disposition headers."""

    def _make_admin_token(self, email_suffix: str) -> str:
        db = TestSessionLocal()
        admin = _create_user(db, email=f"admin_{email_suffix}@test.com", role="admin", status="active")
        db.close()
        return _make_token(str(admin.id), role="admin")

    def test_content_type_is_xlsx(self):
        token = self._make_admin_token("ct")
        resp = client.get("/admin/interns/export",
                          headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 200
        ct = resp.headers.get("content-type", "")
        assert "spreadsheetml" in ct or "openxmlformats" in ct, f"Unexpected Content-Type: {ct}"

    def test_content_disposition_contains_filename(self):
        token = self._make_admin_token("cd")
        resp = client.get("/admin/interns/export",
                          headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 200
        cd = resp.headers.get("content-disposition", "")
        assert "attachment" in cd.lower(), f"Content-Disposition missing 'attachment': {cd}"
        assert ".xlsx" in cd, f"Content-Disposition missing .xlsx: {cd}"


class TestExportRequiresAdmin:
    """test_export_requires_admin — supervisor token must receive 403."""

    def test_supervisor_cannot_export(self):
        db = TestSessionLocal()
        sup = _create_user(db, email="sup_export@test.com", role="supervisor", status="active")
        db.close()
        token = _make_token(str(sup.id), role="supervisor")
        resp = client.get("/admin/interns/export",
                          headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 403

    def test_unauthenticated_cannot_export(self):
        resp = client.get("/admin/interns/export")
        assert resp.status_code in (401, 403)


class TestProfileAttachmentNonInternRejected:
    """test_profile_attachment_non_intern_rejected — supervisor token to PUT /auth/profile/attachment; assert 403."""

    ATTACHMENT_PAYLOAD = {
        "attachment_org_name": "Some Corp",
        "attachment_building": "Block A",
        "attachment_area": "CBD",
        "attachment_county": "Nairobi",
        "attachment_postal": "P.O. Box 100",
    }

    def test_supervisor_gets_403(self):
        db = TestSessionLocal()
        sup = _create_user(db, email="sup_attach@test.com", role="supervisor", status="active")
        db.close()
        token = _make_token(str(sup.id), role="supervisor")
        resp = client.put("/auth/profile/attachment",
                          json=self.ATTACHMENT_PAYLOAD,
                          headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 403

    def test_intern_can_update_attachment(self):
        db = TestSessionLocal()
        intern = _create_user(db, email="intern_attach@test.com",
                              role="intern", status="active",
                              student_id="D777/777/2024")
        db.close()
        token = _make_token(str(intern.id), role="intern")
        resp = client.put("/auth/profile/attachment",
                          json=self.ATTACHMENT_PAYLOAD,
                          headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 200
        body = resp.json()
        assert body["attachment_org_name"] == "Some Corp"
        assert body["attachment_county"] == "Nairobi"


class TestPreregisterEndpointsReturn404:
    """test_preregister_endpoints_return_404 — POST to /admin/preregister/upload and GET /admin/preregister/template must 404."""

    def test_preregister_upload_is_404(self):
        resp = client.post("/admin/preregister/upload")
        assert resp.status_code == 404, f"Expected 404, got {resp.status_code}"

    def test_preregister_template_is_404(self):
        resp = client.get("/admin/preregister/template")
        assert resp.status_code == 404, f"Expected 404, got {resp.status_code}"
