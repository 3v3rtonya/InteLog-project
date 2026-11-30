"""
Property 2: Attachment location fields are persisted exactly as provided.
Tests the Pydantic schema round-trip (no DB needed).

Validates: Requirements 3.3, 3.5
"""
import pytest
from hypothesis import given, settings, strategies as st
from pydantic import ValidationError

from backend.constants import KENYA_COUNTIES_LIST
from backend.schemas import InternSignupRequest

VALID_BASE = {
    "full_name": "Jane Mwangi",
    "email": "jane@test.com",
    "phone": "+254712345678",
    "password": "Test@1234",
    "student_id": "C026-01-0001",
    "school": "School of Computing",
    "department": "Software Engineering",
}

# Strategies for valid non-empty strings (avoid strings that become empty after strip).
# Use printable ASCII excluding whitespace-only possibilities; ensure at least one non-space char.
nonempty_text = st.text(
    alphabet=st.characters(whitelist_categories=("Lu", "Ll", "Nd", "Zs"), whitelist_characters="-./()"),
    min_size=1, max_size=80,
).filter(lambda s: s.strip() != "")


@given(
    org=nonempty_text,
    building=nonempty_text,
    area=nonempty_text,
    county=st.sampled_from(KENYA_COUNTIES_LIST),
    postal=nonempty_text,
)
@settings(max_examples=100)
def test_attachment_fields_roundtrip(org, building, area, county, postal):
    """
    For any valid combination of attachment location values,
    the parsed schema object must return the same values (after strip/normalise).

    Validates: Requirements 3.3, 3.5
    """
    payload = {
        **VALID_BASE,
        "attachment_org_name": org,
        "attachment_building": building,
        "attachment_area": area,
        "attachment_county": county,
        "attachment_postal": postal,
    }
    obj = InternSignupRequest(**payload)
    assert obj.attachment_org_name == org.strip()
    assert obj.attachment_building == building.strip()
    assert obj.attachment_area == area.strip()
    # County is normalised to canonical form — just check it's in the set
    assert obj.attachment_county in KENYA_COUNTIES_LIST
    assert obj.attachment_postal == postal.strip()
