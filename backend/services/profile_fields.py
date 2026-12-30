"""Shared checks for date of birth and gender (12 Dec 2026).

Sign-up (form and Firebase) and Edit profile all accept the same values, so
the rules live here once: gender is one of GENDER_VALUES, date of birth is
YYYY-MM-DD and makes the person 18 or older.
"""
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import HTTPException

GENDER_VALUES = frozenset({"female", "male", "transgender", "other", "prefer_not_to_say"})

UNDER_18_MSG = (
    "This date of birth shows you're under 18, so an account can't be created yet. "
    "You can still use DHARA without one: SOS, helplines and Know Your Rights."
)


def clean_gender(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    if value not in GENDER_VALUES:
        raise HTTPException(400, "gender must be one of: female, male, transgender, other, prefer_not_to_say")
    return value


def age_on(dob: date, today: Optional[date] = None) -> int:
    today = today or datetime.now(timezone.utc).date()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def clean_dob(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    try:
        d = date.fromisoformat(value)
    except ValueError:
        raise HTTPException(400, "dob must be a date in YYYY-MM-DD format")
    if d.year < 1900:
        raise HTTPException(400, "dob must be a date in YYYY-MM-DD format")
    if age_on(d) < 18:
        raise HTTPException(400, UNDER_18_MSG)
    return value
