"""12 Dec 2026: Create account also takes date of birth (18+) and gender."""
import os
from datetime import date

os.environ.setdefault("FIREBASE_PROJECT_ID", "unit-test-project")

import pytest
from fastapi import HTTPException

from services.profile_fields import age_on, clean_dob, clean_gender


def test_gender_values():
    assert clean_gender("female") == "female"
    assert clean_gender("prefer_not_to_say") == "prefer_not_to_say"
    assert clean_gender(None) is None and clean_gender("") is None
    with pytest.raises(HTTPException):
        clean_gender("robot")


def test_dob_rules():
    assert clean_dob("1990-05-01") == "1990-05-01"
    assert clean_dob(None) is None
    with pytest.raises(HTTPException):
        clean_dob("01/05/1990")
    young = date.today().replace(year=date.today().year - 10).isoformat()
    with pytest.raises(HTTPException) as e:
        clean_dob(young)
    assert "18" in e.value.detail


def test_age_on_birthday_edge():
    assert age_on(date(2000, 12, 13), date(2018, 12, 12)) == 17
    assert age_on(date(2000, 12, 12), date(2018, 12, 12)) == 18


def test_signup_models_accept_fields():
    from api.auth_router import RegisterIn
    from api.firebase_auth_router import FirebaseSignInIn
    r = RegisterIn(email="a@b.co", password="x", name="A", phone="9876543210",
                   terms_accepted=True, dob="1990-01-01", gender="male")
    assert r.dob == "1990-01-01" and r.gender == "male"
    f = FirebaseSignInIn(id_token="t" * 30, dob="1990-01-01", gender="female")
    assert f.gender == "female"
    # Older app builds send neither: still accepted.
    assert RegisterIn(email="a@b.co", password="x", name="A", phone="9876543210", terms_accepted=True).dob is None
