"""15 Dec 2026: the server invite list is the single Trusted circle list
(Trusted circle screen + Head Out). Max 3 active people, no duplicates."""
import os
os.environ.setdefault("JWT_SECRET", "test"); os.environ.setdefault("ADMIN_KEY", "test")
os.environ.setdefault("DB_NAME", "dhara_qa_one_circle"); os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:1")
from api.trusted_circle_router import circle_has_duplicate, MAX_CIRCLE, ACTIVE_STATUSES


def test_duplicate_by_phone_in_any_format():
    active = [{"contact_phone": "+91 98765 43210", "contact_email": "a@x.in"}]
    assert circle_has_duplicate(active, "9876543210", "other@x.in")


def test_duplicate_by_email_case_insensitive():
    active = [{"contact_phone": "9000000000", "contact_email": "Sai@Example.com"}]
    assert circle_has_duplicate(active, "9111111111", "sai@example.com")


def test_new_person_is_not_duplicate():
    active = [{"contact_phone": "9000000000", "contact_email": "a@x.in"}]
    assert not circle_has_duplicate(active, "9111111111", "b@x.in")


def test_limits():
    assert MAX_CIRCLE == 3
    assert set(ACTIVE_STATUSES) == {"pending", "accepted"}
