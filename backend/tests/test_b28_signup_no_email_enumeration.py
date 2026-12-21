"""Sign-up with an email that already has an account.

History: B-28 made POST /api/auth/register answer with the same neutral
"Email or password is incorrect" text as a failed login, so the sign-up form
could not be used to find out whether an email is registered.

Owner decision, 21 Dec 2026 (Callistus): the app must say plainly that the
account already exists, because the neutral wording confused people who had
forgotten they had an account. He accepted the trade-off that the sign-up
form now confirms a registered email. Login is unchanged and stays neutral.

Source-level checks only. No network, no live DB.
"""
from __future__ import annotations

import os
import re

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUTH_ROUTER_PATH = os.path.join(BACKEND_DIR, "api", "auth_router.py")
AUTH_TSX_PATH = os.path.join(os.path.dirname(BACKEND_DIR), "frontend", "src", "auth.tsx")

with open(AUTH_ROUTER_PATH, "r", encoding="utf-8") as f:
    AUTH_SRC = f.read()

CLEAR = (
    "An account with this email already exists. Please sign in instead, "
    "or use Forgot password if you do not remember it."
)


def _const(name: str) -> str:
    m = re.search(name + r" = \(\n((?:\s+\".*\"\n)+)\)", AUTH_SRC)
    assert m, f"could not find {name}"
    return "".join(re.findall(r'"((?:[^"\\]|\\.)*)"', m.group(1))).replace('\\"', '"')


def test_duplicate_email_message_is_clear():
    assert _const("ACCOUNT_EXISTS_MSG") == CLEAR


def test_both_duplicate_email_paths_use_the_clear_message():
    # the upfront existence check, and the DuplicateKeyError race path
    sites = re.findall(r"raise HTTPException\(400, ACCOUNT_EXISTS_MSG\)", AUTH_SRC)
    assert len(sites) == 2, f"expected 2 sign-up sites, found {len(sites)}"
    race = re.search(
        r"except DuplicateKeyError:\n(?:\s*#.*\n)*\s*raise HTTPException\((\d+), (.+)\)", AUTH_SRC
    )
    assert race and race.group(2).strip() == "ACCOUNT_EXISTS_MSG"


def test_login_stays_neutral():
    # A failed sign-in must still not say whether the email exists.
    assert AUTH_SRC.count("INVALID_LOGIN_MSG = (") == 1
    assert "raise HTTPException(401, INVALID_LOGIN_MSG)" in AUTH_SRC
    assert "raise HTTPException(400, INVALID_LOGIN_MSG)" not in AUTH_SRC
    assert "already exists" not in _const("INVALID_LOGIN_MSG")


def test_app_shows_the_same_words_on_the_firebase_sign_up_path():
    if not os.path.exists(AUTH_TSX_PATH):
        return  # frontend tree not present in this checkout
    with open(AUTH_TSX_PATH, "r", encoding="utf-8") as f:
        src = f.read()
    assert CLEAR in src
    assert "Email or password is incorrect. If you already have an account" not in src
