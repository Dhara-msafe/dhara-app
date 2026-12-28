"""Scan a notice: the reply is a real letter, a saved scan is not doubled, and
court papers get no letter. The AI and the database are faked."""
import asyncio
import json
import os
import re
from pathlib import Path

import pytest
from fastapi import HTTPException

mm = pytest.importorskip("mongomock_motor")
for k, v in dict(MONGO_URL="mongodb://localhost:1", DB_NAME="dhara_qa_scan", JWT_SECRET="test-secret-scan-reply",
                 OUTBOUND_MODE="simulate").items():
    os.environ.setdefault(k, v)

from api import scan_router as S  # noqa: E402

ME = {"id": "asha"}
IMG = "A" * 200


@pytest.fixture()
def scan(monkeypatch):
    db = mm.AsyncMongoMockClient()["t"]
    monkeypatch.setattr(S, "db", db)
    state = {"answer": {}, "calls": [], "uploads": 0}

    async def ai(**kw):
        state["calls"].append(kw)
        a = state["answer"]
        return (a if isinstance(a, str) else json.dumps(a)), None, "ref"

    async def upload(**kw):
        state["uploads"] += 1
        return {"storage_path": "p"}
    monkeypatch.setattr(S, "send_vision_with_fallback", ai)
    monkeypatch.setattr(S, "upload_evidence", upload)

    def run(answer, user=ME, **body):
        state["answer"] = answer
        return asyncio.run(S.scan_notice(S.ScanIn(image_base64=IMG, **body), user=user))
    run.db, run.state = db, state
    return run


NOTICE = {"extracted_text": "Vacate Flat 3B within 15 days", "document_type": "TENANCY_NOTICE", "is_legal_document": True,
          "summary": "Your landlord wants you to leave.", "action": "See a lawyer.",
          "material_facts": {"issuing_authority": "Sample Advocate", "date_of_issue": "10-12-2026",
                             "reference_number": "SMP/114", "recipient": "Test User"}}


def test_reply_is_added_to_the_saved_scan(scan):
    first = scan(NOTICE)
    assert "reply" not in first
    out = scan({**NOTICE, "reply_letter": "To:\nSample Advocate"}, mode="draft", scan_id=first["scan_id"],
               corrected_text="Vacate Flat 3C")
    assert out["reply"] == "To:\nSample Advocate" and out["scan_id"] == first["scan_id"]
    saved = asyncio.run(scan.db.scan_history.find({}).to_list(10))
    assert len(saved) == 1 and scan.state["uploads"] == 1
    assert saved[0]["reply"] == out["reply"] and saved[0]["summary"] == NOTICE["summary"]
    assert "Vacate Flat 3C" in scan.state["calls"][1]["user_text"]
    assert "reply_letter" in scan.state["calls"][1]["system_message"]
    assert "reply_letter" not in scan.state["calls"][0]["system_message"]


def test_another_persons_scan_is_not_touched(scan):
    first = scan(NOTICE)
    out = scan({**NOTICE, "reply_letter": "x"}, user={"id": "ravi"}, mode="draft", scan_id=first["scan_id"])
    assert "scan_id" not in out
    assert "reply" not in asyncio.run(scan.db.scan_history.find_one({"id": first["scan_id"]}))


def test_no_letter_from_the_ai_still_gives_a_safe_one(scan):
    reply = scan(NOTICE, user=None, mode="draft")["reply"]
    for part in ("Sample Advocate", "10-12-2026", "SMP/114", "does not accept", "Signature", "Test User"):
        assert part in reply
    assert "DHARA" not in reply.upper() and "None" not in reply and "section" not in reply.lower()


@pytest.mark.parametrize("kind", ["COURT_DOCUMENT", "POLICE_DOCUMENT"])
def test_court_and_police_papers_get_no_letter(scan, kind):
    with pytest.raises(HTTPException) as e:
        scan({**NOTICE, "document_type": kind, "reply_letter": "x"}, mode="draft")
    assert e.value.status_code == 422 and "15100" in e.value.detail


def test_cut_off_answer_is_an_error_not_code_on_screen(scan):
    with pytest.raises(HTTPException) as e:
        scan('{"extracted_text":"Vacate Fl')
    assert e.value.status_code == 502


def test_every_letter_is_offered_with_the_fields_of_the_app():
    source = (Path(__file__).parents[2] / "frontend/src/drafts.ts").read_text(encoding="utf-8")
    blocks = re.split(r"^    type: '", source, flags=re.M)[1:]
    app = {b.split("'")[0]: set(re.findall(r"\{ key: '(\w+)'", b)) for b in blocks}
    assert set(S.TEMPLATE_FIELDS) == set(app)
    for kind, fields in S.TEMPLATE_FIELDS.items():
        assert set(fields) <= app[kind], kind
        assert kind in S._system("English", "summary")


@pytest.mark.parametrize("read", ["[UNCLEAR]", "", "[UNCLEAR] 10 [UNCLEAR]"])
def test_a_photo_too_blurred_to_read_is_not_explained(scan, read):
    with pytest.raises(HTTPException) as e:
        scan({**NOTICE, "extracted_text": read})
    assert e.value.status_code == 422
    assert asyncio.run(scan.db.scan_history.count_documents({})) == 0


def test_other_scripts_count_as_text(scan):
    assert scan({**NOTICE, "extracted_text": "कानूनी नोटिस, किराया 15 दिन में जमा करें"})["scan_id"]
