"""Admin dashboard (12 Dec 2026): masking never leaks personal data, and
paths with ids/tokens are grouped. Pure functions, no database needed."""
from api.admin_dashboard_router import mask_email, mask_phone, mask_name, scrub_text, norm_path, ACTIONS
from mailer import _email_type


def test_email_is_masked():
    assert mask_email("ravi.kumar@gmail.com") == "r•••@g•••.com"
    assert "ravi" not in mask_email("ravi.kumar@gmail.com")
    assert mask_email("") == "" and mask_email("not-an-email") == ""


def test_phone_shows_last_four_only():
    assert mask_phone("+91 98765 43210") == "•••• 3210"
    assert mask_phone("12") == ""


def test_name_first_letter_only():
    assert mask_name("Ravi Kumar") == "R•••"


def test_free_text_is_scrubbed():
    out = scrub_text("no account for ravi.kumar@gmail.com / +919876543210")
    assert "ravi.kumar" not in out and "98765" not in out


def test_ids_and_tokens_in_paths_are_hidden():
    assert norm_path("/api/journeys/3f2a9c1e-1111-2222-3333-444455556666/ping") == "/api/journeys/:id/ping"
    assert norm_path("/api/track/AbCdEfGhIjKlMnOpQrStUv") == "/api/track/:id"


def test_email_log_never_keeps_the_subject():
    assert _email_type("DHARA account verification code: 123456") == "Sign-up code"
    assert _email_type("Ravi has arrived safely") == "Head Out: arrived safely"


def test_delete_is_an_action():
    assert "delete" in ACTIONS


def test_unraised_http_exception_is_not_a_failure():
    from services import trace
    from fastapi import HTTPException
    trace.install()
    t = trace.start()
    HTTPException(400, "built but never raised")
    assert t["fail"] is not None   # recorded at creation...
    assert trace.finish(t, 200)["fail"] is None
    t = trace.start()
    HTTPException(400, "raised")
    assert trace.finish(t, 400)["fail"]["status"] == 400
    trace._TRACE.set(None)
