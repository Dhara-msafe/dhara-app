"""28 Dec 2026: there is no paid plan. Everyone, guests included, can ask as
much as they like; no Pro marks, no paywall, and no payment can be started.

In-process: an in-memory database, no HTTP and no AI call.
"""
import asyncio
import os
import sys

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
mongomock_motor = pytest.importorskip("mongomock_motor")

import api.auth_router as auth  # noqa: E402
import api.chat_router as chat  # noqa: E402
import dependencies as deps  # noqa: E402


def run(coro):
    # Not asyncio.run: it clears the event loop other test files rely on.
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


FUTURE = "2999-01-01T00:00:00+00:00"


@pytest.fixture()
def db(monkeypatch):
    fake = mongomock_motor.AsyncMongoMockClient()["dhara_qa_free"]
    for mod in (deps, chat, auth):
        monkeypatch.setattr(mod, "db", fake)
    return fake


def _plan(monkeypatch, on):
    for mod in (deps, chat, auth):
        monkeypatch.setattr(mod, "PRO_PLAN_ENABLED", on)


def _user(**kw):
    return {"id": "u1", "email": "u@example.com", "name": "U", **kw}


async def _use(user, times):
    for _ in range(times):
        await deps.meter_llm_use(user, "question")


def test_no_limit_per_person(db):
    run(_use(_user(), 200))


def test_use_is_still_counted(db):
    async def go():
        await _use(_user(), 40)
        return await db.usage_daily.find_one({"scope": "user", "user_id": "u1"})
    assert run(go())["count"] == 40


def test_no_daily_stop_for_the_whole_app(db, monkeypatch):
    # Even when a server still has the old number set.
    monkeypatch.setattr(deps, "APP_DAILY_LLM_CALLS", 3)
    run(_use(_user(), 20))


def test_the_app_wide_cap_answers_429_when_switched_on(db, monkeypatch):
    monkeypatch.setattr(deps, "APP_DAILY_CAP_ENABLED", True)
    monkeypatch.setattr(deps, "APP_DAILY_LLM_CALLS", 3)
    with pytest.raises(HTTPException) as e:
        run(_use(_user(), 4))
    assert e.value.status_code == 429
    assert e.value.detail["limit"] is True and e.value.detail["scope"] == "app"


def test_a_per_person_ceiling_can_be_set(db, monkeypatch):
    monkeypatch.setattr(deps, "PERSON_DAILY_LLM_CALLS", 5)
    run(_use(_user(), 5))
    with pytest.raises(HTTPException) as e:
        run(_use(_user(), 1))
    assert e.value.detail["limit"] is True
    assert "Pro" not in e.value.detail["message"]


def test_the_old_limit_returns_with_the_paid_plan(db, monkeypatch):
    _plan(monkeypatch, True)
    with pytest.raises(HTTPException) as e:
        run(_use(_user(), 31))
    assert e.value.detail["cap"] == deps.FREE_DAILY_QUERIES


def test_pro_marks_are_ignored_but_kept(db):
    async def go():
        await db.users.insert_one(_user(is_pro=True, pro_since="2026-12-01"))
        me = await auth.me(await db.users.find_one({"id": "u1"}, {"_id": 0}))
        return me, await db.users.find_one({"id": "u1"})
    me, stored = run(go())
    assert me["is_pro"] is False and me["pro_since"] is None
    assert stored["is_pro"] is True


def test_older_apps_never_see_a_guest_as_used_up(db):
    me = run(auth.me(_user(is_guest=True, guest_question_count=5, guest_question_limit=5)))
    assert me["guest_question_count"] < me["guest_question_limit"] - 1


def _ask(user, monkeypatch, mode="basic"):
    """Returns ("answer" | "limit" | "paywall", modes asked of the AI)."""
    prompts = []

    class Reached(Exception):
        pass

    def fake_prompt(*a, **kw):
        prompts.append(kw.get("is_pro"))
        raise Reached
    monkeypatch.setattr(chat, "build_system_prompt", fake_prompt)

    async def go():
        await chat.db.users.insert_one(dict(user))
        body = chat.ChatIn(message="My landlord will not return my deposit. What can I do?",
                           language="en", language_name="English", mode=mode)
        try:
            resp = await chat.chat_stream(body, user=user)
        except Reached:
            return "answer"
        except HTTPException as e:
            return "paywall" if e.status_code == 402 else e
        text = b"".join([c if isinstance(c, bytes) else c.encode() async for c in resp.body_iterator]).decode()
        return "limit" if "guest_limit_reached" in text else text
    return run(go()), prompts


GUEST = _user(is_guest=True, guest_question_count=5, guest_question_limit=5, guest_expires_at=FUTURE)


def test_a_guest_can_keep_asking(db, monkeypatch):
    assert _ask(GUEST, monkeypatch) == ("answer", [False])


def test_a_guest_was_stopped_before(db, monkeypatch):
    _plan(monkeypatch, True)
    assert _ask(GUEST, monkeypatch)[0] == "limit"


def test_no_paywall(db, monkeypatch):
    assert _ask(_user(pro_samples_used=99), monkeypatch, mode="pro") == ("answer", [False])


def test_the_paywall_was_there_before(db, monkeypatch):
    _plan(monkeypatch, True)
    assert _ask(_user(pro_samples_used=99), monkeypatch, mode="pro")[0] == "paywall"


def test_letters_stay_unlimited(db):
    async def go():
        user = _user(drafts_used=50)
        await db.users.insert_one(dict(user))
        return await chat.consume_draft({"draft_type": "domestic_violence"}, user=user)
    out = run(go())
    assert out["ok"] and out["drafts_remaining"] >= 1


def test_no_payment_can_be_started(db):
    import api.upi_billing_router as upi
    import server
    for call in (
        server.create_checkout(server.CheckoutIn(return_url="https://example.com"), user=_user()),
        server.razorpay_submit_payment(server.RazorpayVerifyIn(payment_id="pay_x1"), user=_user()),
        upi.submit_upi_payment(upi.UPISubmitIn(utr="123456789012"), user=_user()),
    ):
        with pytest.raises(HTTPException) as e:
            run(call)
        assert e.value.status_code == 503
    assert run(upi.upi_config())["configured"] is False
    offers = run(server.pricing())["providers"]
    assert not offers["stripe"]["enabled"] and not offers["razorpay"]["enabled"]
