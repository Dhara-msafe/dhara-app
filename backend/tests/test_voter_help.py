"""Voter help: list dates of every state, and the answer page for older app builds."""
import io
import os
import re
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

for k, v in dict(MONGO_URL="mongodb://localhost:1", DB_NAME="dhara_qa_voter", JWT_SECRET="test-secret-voter-help",
                 OUTBOUND_MODE="simulate").items():
    os.environ.setdefault(k, v)

from api import fir_router, voter_router  # noqa: E402
from states import STATE_BY_CODE  # noqa: E402

pdfplumber = pytest.importorskip("pdfplumber")


@pytest.fixture(scope="module")
def api():
    app = FastAPI()
    app.include_router(voter_router.router, prefix="/api")
    app.include_router(fir_router.router, prefix="/api")
    return TestClient(app)


def test_every_state_once_with_a_government_source_and_dates_in_order():
    import json
    schedules = json.loads(voter_router.DATES_FILE.read_text(encoding="utf-8"))["schedules"]
    codes = [c for s in schedules for c in s["states"]]
    assert sorted(codes) == sorted(STATE_BY_CODE)
    for s in schedules:
        assert re.match(r"https://(www\.eci|newsonair)\.gov\.in/", s["source_url"])
        days = [date.fromisoformat(s[k]) for k in voter_router.DATE_KEYS if k in s]
        assert days == sorted(days), s["states"]
        assert set(s) - {"states", "source", "source_url"} <= set(voter_router.DATE_KEYS)


def test_one_state_at_a_time(api):
    r = api.get("/api/voter/list-dates/ka")
    assert r.json()["dates"]["claims_to"] == "2026-12-31" and r.json()["state_name"] == "Karnataka"
    assert api.get("/api/voter/list-dates/HP").json()["dates"] == {}
    assert api.get("/api/voter/list-dates/XX").status_code == 404


@pytest.mark.parametrize("lang,word", [("en", "Moved to a new address"), ("hi", "फॉर्म"), ("mr", "फॉर्म")])
def test_old_answer_page_is_readable_and_never_claims_to_be_the_form(api, lang, word):
    r = api.post("/api/voter/pdf", json={"form_type": "form8", "language": lang, "answers": {
        "applicant_name_en": "Asha Example", "change_type": "F8Q2_A", "new_address": "1 Test Road", "declaration": "confirmed"}})
    assert r.status_code == 200
    with pdfplumber.open(io.BytesIO(r.content)) as pdf:
        text = "\n".join(p.extract_text() for p in pdf.pages)
        fonts = {c["fontname"] for p in pdf.pages for c in p.chars}
    assert all("Hind" in f for f in fonts), fonts
    assert "F8Q2" not in text and "confirmed" not in text and "draft" not in text.lower()
    if lang == "en":
        assert word in text and "This page is not the form" in text
