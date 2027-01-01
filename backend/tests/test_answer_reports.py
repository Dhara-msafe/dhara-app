"""Report under an Ask answer: saved for the signed-in person, shown to the team
on the admin dashboard, and removed with the account. In-memory Mongo."""
import asyncio
import os

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

mm = pytest.importorskip("mongomock_motor")

ME = {"id": "asha"}


@pytest.fixture()
def env(monkeypatch):
    for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-answer-reports",
                     DB_NAME="dhara_qa_reports", EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
        os.environ.setdefault(k, v)
    from api import admin_dashboard_router, answer_reports_router
    db = mm.AsyncMongoMockClient()["dhara_qa_reports"]
    for mod in (admin_dashboard_router, answer_reports_router):
        monkeypatch.setattr(mod, "db", db)
    monkeypatch.setattr(admin_dashboard_router, "_require", lambda *a, **k: None)
    return db


def _body(**kw):
    from api.answer_reports_router import AnswerReportIn
    return AnswerReportIn(**{"reason": "wrong", "answer": "Section 420 is seven years.", **kw})


def test_report_is_saved_and_the_team_can_check_it(env):
    from api.admin_dashboard_router import dash_answer_report_checked, dash_answer_reports
    from api.answer_reports_router import report_answer

    async def run():
        assert await report_answer(_body(answer="a" * 20000, note="  old law  ", question="Cheating?"), ME) == {"ok": True}
        saved = await env.answer_reports.find_one({"user_id": "asha"})
        assert len(saved["answer"]) == 8000 and saved["note"] == "old law"

        out = await dash_answer_reports(None, None)
        assert out["new"] == 1 and out["rows"][0]["reason"] == "Wrong or out of date"
        assert "user_id" not in out["rows"][0]

        await dash_answer_report_checked(out["rows"][0]["id"], None, None)
        assert (await dash_answer_reports(None, None))["new"] == 0
        with pytest.raises(HTTPException) as e:
            await dash_answer_report_checked("nope", None, None)
        assert e.value.status_code == 404
    asyncio.run(run())


def test_a_day_has_a_ceiling_and_a_reason_is_required(env, monkeypatch):
    from api import answer_reports_router as mod
    monkeypatch.setattr(mod, "MAX_PER_DAY", 2)

    async def run():
        await mod.report_answer(_body(), ME)
        await mod.report_answer(_body(), ME)
        with pytest.raises(HTTPException) as e:
            await mod.report_answer(_body(), ME)
        assert e.value.status_code == 429
        await mod.report_answer(_body(), {"id": "ravi"})
    asyncio.run(run())
    with pytest.raises(ValidationError):
        _body(reason="nonsense")


def test_reports_go_with_the_account_and_the_route_is_live(env):
    import account_deletion
    import server
    assert "answer_reports" in account_deletion._SIMPLE_USER_ID_COLLECTIONS
    assert "/api/chat/report-answer" in {getattr(r, "path", "") for r in server.app.routes}
    # App links open the copy installed from the Play Store too.
    assert len(server._DHARA_ANDROID_CERT_SHA256) == 2


def test_a_draft_scan_or_translation_can_be_reported_too(env):
    from api.admin_dashboard_router import dash_answer_reports
    from api.answer_reports_router import report_answer

    async def run():
        for kind in ("draft", "scan", "translation"):
            await report_answer(_body(kind=kind), ME)
        rows = (await dash_answer_reports(None, None))["rows"]
        assert {r["kind"] for r in rows} == {"Draft", "Scan result", "Translation"}
    asyncio.run(run())
