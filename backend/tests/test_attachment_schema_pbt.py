"""
Property-based tests for InternSignupRequest attachment location validation.
Run with: pytest backend/tests/test_attachment_schema_pbt.py -v
"""
import re
import pytest
from hypothesis import given, settings, strategies as st
from pydantic import ValidationError

from backend.constants import KENYA_COUNTIES, KENYA_COUNTIES_LIST
from backend.schemas import InternSignupRequest, AttachmentLocationUpdateRequest

VALID_BASE = {
    "full_name": "Jane Mwangi",
    "email": "jane@test.com",
    "phone": "+254712345678",
    "password": "Test@1234",
    "student_id": "C026-01-0001/2024",
    "school": "School of Computing",
    "department": "Software Engineering",
    "attachment_org_name": "Ministry of Labour",
    "attachment_building": "NSSF Building",
    "attachment_area": "Upperhill",
    "attachment_county": "Nairobi",
    "attachment_postal": "P.O. Box 30265",
}

ATTACH_FIELDS = [
    "attachment_org_name",
    "attachment_building",
    "attachment_area",
    "attachment_county",
    "attachment_postal",
]


@pytest.mark.parametrize("field", ATTACH_FIELDS)
def test_missing_attachment_field_raises(field):
    payload = {**VALID_BASE}
    del payload[field]
    with pytest.raises(ValidationError):
        InternSignupRequest(**payload)


@pytest.mark.parametrize("field", ATTACH_FIELDS)
def test_empty_attachment_field_raises(field):
    payload = {**VALID_BASE, field: ""}
    with pytest.raises(ValidationError):
        InternSignupRequest(**payload)


@given(county=st.sampled_from(KENYA_COUNTIES_LIST))
@settings(max_examples=47)
def test_valid_county_accepted(county):
    """Property 3: all 47 Kenya counties are accepted (including Murang'a)."""
    payload = {**VALID_BASE, "attachment_county": county}
    obj = InternSignupRequest(**payload)
    assert obj.attachment_county in KENYA_COUNTIES


def test_muranga_county_accepted():
    """Murang'a with apostrophe must be accepted (apostrophe-title-case bug regression test)."""
    payload = {**VALID_BASE, "attachment_county": "Murang'a"}
    obj = InternSignupRequest(**payload)
    assert obj.attachment_county == "Murang'a"


@given(county=st.text(min_size=1, max_size=50).filter(
    lambda s: re.sub(r"[A-Za-z]+", lambda m: m.group(0).capitalize(), s.strip()) not in KENYA_COUNTIES
))
@settings(max_examples=100)
def test_invalid_county_rejected(county):
    payload = {**VALID_BASE, "attachment_county": county}
    with pytest.raises(ValidationError):
        InternSignupRequest(**payload)


@pytest.mark.parametrize("field", ATTACH_FIELDS)
def test_update_request_missing_field_raises(field):
    payload = {
        "attachment_org_name": "Ministry of Labour",
        "attachment_building": "NSSF Building",
        "attachment_area": "Upperhill",
        "attachment_county": "Nairobi",
        "attachment_postal": "P.O. Box 30265",
    }
    del payload[field]
    with pytest.raises(ValidationError):
        AttachmentLocationUpdateRequest(**payload)


def test_valid_intern_signup_request():
    obj = InternSignupRequest(**VALID_BASE)
    assert obj.attachment_county == "Nairobi"
    assert obj.attachment_org_name == "Ministry of Labour"
