"""Tester checklist (21 Dec 2026): saved results keep only the page's own
fields, and tester tokens are separate from app sessions. No database needed."""
import jwt

from api.tester_router import _clean_state, _clean_summary, make_tester_token, _tester_key
from config.settings import JWT_SECRET, JWT_ALG


def test_state_keeps_only_known_fields():
    out = _clean_state({"r": {"install-0": {"v": "pass", "x": 1}, "install-1": {"v": "fail", "s": "Blocker", "note": "n"},
                              "bad id!": {"v": "pass"}, "install-2": {"v": "evil", "s": "huge"}},
                        "g": {"t-name": "Tess", "BAD": "x"}})
    assert out["r"] == {"install-0": {"v": "pass"}, "install-1": {"v": "fail", "s": "Blocker", "note": "n"}}
    assert out["g"] == {"t-name": "Tess"}


def test_notes_are_capped():
    out = _clean_state({"r": {"a-0": {"note": "x" * 5000}}, "g": {}})
    assert len(out["r"]["a-0"]["note"]) == 2000


def test_summary_numbers_are_safe():
    s = _clean_summary({"total": "185", "pass": -3, "fail": "x", "fails": [{"id": "1.2", "s": "Blocker"}, "junk"]})
    assert s["total"] == 185 and s["pass"] == 0 and s["fail"] == 0 and len(s["fails"]) == 1


def test_tester_token_is_not_an_app_token():
    tok = make_tester_token("u1")
    assert jwt.decode(tok, _tester_key(), algorithms=[JWT_ALG])["scope"] == "tester"
    try:
        jwt.decode(tok, JWT_SECRET, algorithms=[JWT_ALG])
        assert False, "tester token must not verify with the app key"
    except jwt.InvalidSignatureError:
        pass
