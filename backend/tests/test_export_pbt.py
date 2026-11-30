"""
Property-based and example tests for export filter + sort order logic.
Tests the pure sorting logic extracted from _build_intern_export_bytes.

**Validates: Requirements 6.1, 7.3, 7.4, 7.6**
"""
import pytest
from hypothesis import given, settings, strategies as st
from collections import Counter, namedtuple
from backend.constants import KENYA_COUNTIES_LIST

# ── Replicate the sort key from admin.py (pure, no DB needed) ──────────────

FakeIntern = namedtuple("FakeIntern", [
    "attachment_county", "attachment_area", "full_name",
    "status", "supervisor_id", "role"
])

def _sort_key(intern, county_counts):
    county = (intern.attachment_county or "").strip()
    area   = (intern.attachment_area   or "").lower()
    name   = (intern.full_name         or "").lower()
    return (-county_counts[county], area, name)


def build_sorted_rows(interns):
    """Mirror the filter+sort from _build_intern_export_bytes without touching DB."""
    eligible = [
        i for i in interns
        if i.role == "intern"
        and i.status in ("active", "pending")
        and i.supervisor_id is not None
    ]
    county_counts = Counter((i.attachment_county or "").strip() for i in eligible)
    return sorted(eligible, key=lambda i: _sort_key(i, county_counts))


# ── Property 4: export filter ─────────────────────────────────────────────

def make_intern(county="Nairobi", area="Westlands", name="A", status="active", supervisor_id="x", role="intern"):
    return FakeIntern(county, area, name, status, supervisor_id, role)


def test_filter_excludes_unlinked():
    interns = [
        make_intern(supervisor_id=None),   # unlinked — exclude
        make_intern(supervisor_id="abc"),  # linked — include
    ]
    result = build_sorted_rows(interns)
    assert len(result) == 1
    assert result[0].supervisor_id == "abc"


def test_filter_excludes_non_intern_role():
    interns = [
        make_intern(role="supervisor"),
        make_intern(role="intern"),
    ]
    result = build_sorted_rows(interns)
    assert len(result) == 1
    assert result[0].role == "intern"


def test_filter_excludes_bad_status():
    interns = [
        make_intern(status="suspended"),
        make_intern(status="waiting"),
        make_intern(status="active"),
        make_intern(status="pending"),
    ]
    result = build_sorted_rows(interns)
    assert len(result) == 2
    assert all(i.status in ("active", "pending") for i in result)


@given(st.lists(
    st.builds(
        FakeIntern,
        attachment_county=st.sampled_from(KENYA_COUNTIES_LIST),
        attachment_area=st.text(min_size=1, max_size=20),
        full_name=st.text(min_size=1, max_size=30),
        status=st.sampled_from(["active", "pending", "suspended", "waiting"]),
        supervisor_id=st.one_of(st.none(), st.just("linked")),
        role=st.just("intern"),
    ),
    min_size=0, max_size=30,
))
@settings(max_examples=100)
def test_filter_property_only_eligible_returned(interns):
    """Property 4: Export filter excludes non-qualifying interns.

    **Validates: Requirements 6.1, 7.3, 7.4**
    """
    result = build_sorted_rows(interns)
    for i in result:
        assert i.status in ("active", "pending")
        assert i.supervisor_id is not None
        assert i.role == "intern"


# ── Property 5: sort order ────────────────────────────────────────────────

def test_sort_county_by_descending_count():
    """County with more interns must appear before county with fewer."""
    interns = [
        make_intern(county="Mombasa", name="Z"),
        make_intern(county="Nairobi", name="A"),
        make_intern(county="Nairobi", name="B"),
    ]
    result = build_sorted_rows(interns)
    counties_in_order = [i.attachment_county for i in result]
    assert counties_in_order == ["Nairobi", "Nairobi", "Mombasa"]


def test_sort_area_ascending_within_county():
    interns = [
        make_intern(county="Nairobi", area="Westlands", name="A"),
        make_intern(county="Nairobi", area="Kibera",    name="A"),
        make_intern(county="Nairobi", area="Upperhill", name="A"),
    ]
    result = build_sorted_rows(interns)
    areas = [i.attachment_area for i in result]
    assert areas == sorted(areas, key=str.lower)


def test_sort_name_ascending_within_area():
    interns = [
        make_intern(county="Nairobi", area="CBD", name="Zara"),
        make_intern(county="Nairobi", area="CBD", name="Alice"),
        make_intern(county="Nairobi", area="CBD", name="Mike"),
    ]
    result = build_sorted_rows(interns)
    names = [i.full_name for i in result]
    assert names == sorted(names, key=str.lower)


@given(st.lists(
    st.builds(
        FakeIntern,
        attachment_county=st.sampled_from(KENYA_COUNTIES_LIST[:5]),
        attachment_area=st.sampled_from(["CBD", "Westlands", "Kibera"]),
        full_name=st.text(alphabet=st.characters(whitelist_categories=("Lu", "Ll")), min_size=1, max_size=15),
        status=st.just("active"),
        supervisor_id=st.just("linked"),
        role=st.just("intern"),
    ),
    min_size=1, max_size=20,
))
@settings(max_examples=100)
def test_sort_invariant(interns):
    """Property 5: Export sort order invariant — for any input, the result is correctly sorted by (−count, area, name).

    **Validates: Requirements 7.6**
    """
    result = build_sorted_rows(interns)
    county_counts = Counter((i.attachment_county or "").strip() for i in result)
    for a, b in zip(result, result[1:]):
        key_a = _sort_key(a, county_counts)
        key_b = _sort_key(b, county_counts)
        assert key_a <= key_b, f"Sort violated: {a} before {b}"
