"""
test_whatsapp_alerts.py — Head Out alerts on WhatsApp (Dec 2026).

Nothing leaves the machine: Meta's API is replaced by a fake HTTP client that
records what would have been sent. The fan-out tests need a real local
MongoDB (atomic once-only claims) and are skipped without one.

  - +91 numbers are read from what people type by hand;
  - a template call with the wrong number of variables is refused;
  - without the Meta settings, or with the channel not live, nothing is sent
    and the attempt is kept in qa_outbox;
  - with them, one correct request goes to the Graph API;
  - a trusted person with no app who agreed gets each alert ONCE, even when
    the same alert is triggered again;
  - a person with the app gets a push and no WhatsApp;
  - no WhatsApp without consent, or without the alert type's permission;
  - a muted link still gets missed check-in and help, not routine updates;
  - the invitation goes on WhatsApp to someone without the app, and
    accepting records WhatsApp consent.
"""
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from motor.motor_asyncio import AsyncIOMotorClient

import services.whatsapp as wa
import services.outbound_guard as og

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://localhost:27017")
LIVE_ENV = {
    "OUTBOUND_MODE": "live", "OUTBOUND_PROFILE": "push_only",
    "WHATSAPP_ACCESS_TOKEN": "test-token", "WHATSAPP_PHONE_NUMBER_ID": "1234567890",
    "PILOT_WHATSAPP_NUMBERS": "",
    "PUBLIC_BASE_URL": "https://dhara.example", "GUARDIAN_LINK_SECRET": "s3cret",
}


class FakeMeta:
    """Stands in for httpx.AsyncClient; records every request."""
    calls: list = []
    status = 200

    def __init__(self, *a, **kw):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, url, headers=None, json=None):
        FakeMeta.calls.append({"url": url, "headers": headers, "json": json})

        class R:
            status_code = FakeMeta.status

            def json(self_inner):
                if FakeMeta.status >= 400:
                    return {"error": {"code": 132001, "message": "Template name does not exist"}}
                return {"messages": [{"id": f"wamid.{len(FakeMeta.calls)}"}]}
        return R()


@pytest.fixture(autouse=True)
def fake_meta(monkeypatch):
    import httpx
    FakeMeta.calls = []
    FakeMeta.status = 200
    monkeypatch.setattr(httpx, "AsyncClient", FakeMeta)
    # These tests cover the button (v3) wording, which production skips
    # unless WHATSAPP_TRY_V3 is on (17 Dec 2026).
    monkeypatch.setenv("WHATSAPP_TRY_V3", "true")
    from services import whatsapp as _wa
    _wa._MISSING_TEMPLATES.clear()
    yield FakeMeta


# ── Numbers ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("raw,want", [
    ("9876543210", "+919876543210"),
    ("+91 98765 43210", "+919876543210"),
    ("098765-43210", "+919876543210"),
    ("919876543210", "+919876543210"),
    ("0091 9876543210", "+919876543210"),
    ("+44 7700 900123", "+447700900123"),
    ("12345", None),
    ("5876543210", None),          # not an Indian mobile
    ("+91 5876543210", None),
    ("", None),
    (None, None),
])
def test_to_e164(raw, want):
    assert wa.to_e164(raw) == want


def test_mask_never_shows_whole_number():
    assert wa.mask("+919876543210") == "+91******3210"


def test_params_are_one_clean_line():
    p = wa.build_payload("+919876543210", "dhara_arrived_safe", ["Priya\n\tSharma   x", ""])
    assert wa.greeting_name({"contact_name": "  Anita Rao "}) == "Anita"
    assert wa.greeting_name({}) == "there"
    texts = [x["text"] for x in p["template"]["components"][0]["parameters"]]
    assert texts == ["Priya Sharma x", "-"]
    assert p["to"] == "919876543210"
    assert p["template"]["language"] == {"code": "en"}


# ── Sending ──────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_wrong_variable_count_is_refused(monkeypatch):
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    res = await wa.send_template(to_phone="9876543210", template="dhara_arrived_safe", params=["a"])
    assert res["status"] == "failed" and not FakeMeta.calls


@pytest.mark.asyncio
async def test_simulated_without_meta_settings(monkeypatch):
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("WHATSAPP_ACCESS_TOKEN")
    sim = AsyncMock(return_value="simulated-1")
    with patch.object(og, "record_simulated", sim), patch.object(wa, "_log", AsyncMock()):
        res = await wa.send_template(to_phone="9876543210", template="dhara_arrived_safe", params=["Anita", "Priya"])
    assert res == {"status": "simulated", "reason": "not_configured"}
    assert not FakeMeta.calls and sim.await_count == 1


@pytest.mark.asyncio
async def test_simulated_when_channel_not_live(monkeypatch):
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setenv("OUTBOUND_PROFILE", "internal_qa")
    with patch.object(og, "record_simulated", AsyncMock(return_value="s")), \
         patch.object(wa, "_log", AsyncMock()):
        res = await wa.send_template(to_phone="9876543210", template="dhara_arrived_safe", params=["Anita", "Priya"])
    assert res["status"] == "simulated" and res["reason"] == "channel_not_live"
    assert not FakeMeta.calls


@pytest.mark.asyncio
async def test_pilot_list_holds_other_numbers(monkeypatch):
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setenv("PILOT_WHATSAPP_NUMBERS", "+91 99999 00000")
    with patch.object(wa, "_log", AsyncMock()):
        res = await wa.send_template(to_phone="9876543210", template="dhara_arrived_safe", params=["Anita", "Priya"])
        ok = await wa.send_template(to_phone="9999900000", template="dhara_arrived_safe", params=["Anita", "Priya"])
    assert res["status"] == "skipped" and ok["status"] == "sent"
    assert len(FakeMeta.calls) == 1


@pytest.mark.asyncio
async def test_live_send_hits_graph_api(monkeypatch):
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    log = AsyncMock()
    with patch.object(wa, "_log", log):
        res = await wa.send_template(to_phone="+91 98765 43210", template="dhara_arrived_safe", params=["Anita", "Priya"])
    assert res == {"status": "sent", "wamid": "wamid.1"}
    call = FakeMeta.calls[0]
    assert call["url"] == "https://graph.facebook.com/v24.0/1234567890/messages"
    assert call["headers"] == {"Authorization": "Bearer test-token"}
    assert call["json"]["template"]["name"] == "dhara_arrived_safe"
    logged = log.await_args.args[0]
    assert logged["to"] == "+91******3210" and "test-token" not in str(logged)


@pytest.mark.asyncio
async def test_meta_refusal_is_reported_not_raised(monkeypatch):
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    FakeMeta.status = 400
    with patch.object(wa, "_log", AsyncMock()):
        res = await wa.send_template(to_phone="9876543210", template="dhara_arrived_safe", params=["Anita", "Priya"])
    assert res["status"] == "failed" and res["error_code"] == 132001


def test_push_only_profile_has_whatsapp_live(monkeypatch):
    monkeypatch.setenv("OUTBOUND_MODE", "live")
    monkeypatch.setenv("OUTBOUND_PROFILE", "push_only")
    assert og.should_send(og.WHATSAPP)
    assert not og.should_send(og.SMS) and og.should_send(og.EMAIL)
    monkeypatch.setenv("OUTBOUND_MODE", "simulate")
    assert not og.should_send(og.WHATSAPP)


# ── Journey fan-out (real MongoDB) ──────────────────────────────────────────

def _iso(s: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=s)).isoformat()


OWNER = {"id": "owner-wa", "name": "Priya"}
PERMS = {"journey_status": True, "expected_arrival": True, "temp_location": True,
         "missed_checkin": True, "emergency_requests": True}


@pytest_asyncio.fixture
async def env(monkeypatch):
    client = AsyncIOMotorClient(MONGO, serverSelectionTimeoutMS=1500)
    try:
        await client.admin.command("ping")
    except Exception:
        pytest.skip("no local MongoDB")
    for k, v in LIVE_ENV.items():
        monkeypatch.setenv(k, v)
    import api.alerts_router as ar
    import api.journey_router as jr
    import api.trusted_circle_router as tc
    import dependencies
    db = client[f"dhara_test_wa_{uuid.uuid4().hex[:8]}"]
    tok = "TOK-" + uuid.uuid4().hex[:6]
    now = _iso(0)
    links = {
        # no app, agreed: gets WhatsApp
        "wa": {"id": f"LWA-{tok}", "contact_phone": "98765 43210", "whatsapp_consent_at": now},
        # has the app but replied STOP on WhatsApp: push only
        "app": {"id": f"LAPP-{tok}", "invitee_user_id": "guard-app", "contact_phone": "9123456780",
                "whatsapp_stopped_at": now},
        # no app, never agreed to WhatsApp (accepted before Dec 2026)
        "old": {"id": f"LOLD-{tok}", "contact_phone": "9000000001"},
        # no app, agreed, but muted routine updates
        "mute": {"id": f"LMUTE-{tok}", "contact_phone": "9000000002", "whatsapp_consent_at": now,
                 "muted": True},
        # no app, agreed, but did not allow emergency requests
        "noemg": {"id": f"LNOEMG-{tok}", "contact_phone": "9000000003", "whatsapp_consent_at": now,
                  "permissions": {**PERMS, "emergency_requests": False}},
    }
    for l in links.values():
        await db.trusted_circle_links.insert_one({
            "owner_id": OWNER["id"], "status": "accepted", "permissions": PERMS,
            "invitee_user_id": None, **l,
        })
    rec = {
        "token": tok, "user_id": OWNER["id"], "status": "in_progress",
        "sharing_revoked_at": None, "destination": "Office",
        "expected_checkin_at": _iso(-600),
        "recipient_link_ids": [l["id"] for l in links.values()],
        "last_location": {"area": "Indiranagar", "lat": 12.97, "lng": 77.64,
                          "accuracy": 20, "updated_at": _iso(-60)},
    }
    pushes = AsyncMock()
    ar._alert_key_index_ready = False
    import push as push_mod
    push_mod._indexes_ready = False
    with patch.object(jr, "db", db), patch.object(ar, "db", db), patch.object(tc, "db", db), \
         patch.object(dependencies, "db", db), \
         patch.object(ar, "send_push", pushes), patch.object(tc, "send_push", pushes), \
         patch.object(jr, "_email_linked_recipient", AsyncMock(return_value=False)):
        yield db, rec, links, pushes, jr, tc
    await client.drop_database(db.name)
    client.close()


def _sent_to():
    return [c["json"]["to"] for c in FakeMeta.calls]


@pytest.mark.asyncio
async def test_started_goes_once_to_agreed_no_app_people(env):
    db, rec, links, pushes, jr, _ = env
    await jr._notify_linked_recipients(OWNER, rec, "journey_started")
    await jr._notify_linked_recipients(OWNER, rec, "journey_started")   # retried
    assert sorted(_sent_to()) == ["919000000003", "919876543210"]       # wa + noemg; muted skips routine
    first = FakeMeta.calls[0]["json"]["template"]
    # Dec 2026: with location allowed, the journey-started message carries a
    # "View live journey" button whose URL ends in a per-person token.
    assert first["name"] == "dhara_journey_live_v2"
    texts = [p["text"] for p in first["components"][0]["parameters"]]
    assert texts[0] == "there" and texts[1] == "Priya" and texts[2] == "Office"
    assert len(texts) == 4
    btn = first["components"][1]
    assert btn["type"] == "button" and btn["sub_type"] == "url" and btn["index"] == "0"
    assert len(btn["parameters"][0]["text"]) >= 40
    assert pushes.await_count == 1                                       # the app person, once


@pytest.mark.asyncio
async def test_missed_checkin_reaches_muted_but_not_without_consent(env):
    db, rec, links, pushes, jr, _ = env
    sfx = rec["expected_checkin_at"]
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix=sfx)
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix=sfx)
    assert sorted(_sent_to()) == ["919000000002", "919000000003", "919876543210"]
    tpl = FakeMeta.calls[0]["json"]["template"]
    body = [p["text"] for p in tpl["components"][0]["parameters"]]
    # 12 Dec 2026: spaced-out wording; the area is its own line and the live
    # map is a button (112 is fixed text in the template).
    assert tpl["name"] == "dhara_missed_checkin_v3"
    assert body[0] == "there" and body[1] == "Priya" and body[3] == "Indiranagar"
    assert tpl["components"][1]["sub_type"] == "url"


@pytest.mark.asyncio
async def test_help_respects_emergency_permission(env):
    db, rec, links, pushes, jr, _ = env
    await jr._notify_linked_recipients(OWNER, rec, "help_requested", idempotency_suffix="t1")
    assert sorted(_sent_to()) == ["919000000002", "919876543210"]        # not noemg, not old
    assert FakeMeta.calls[0]["json"]["template"]["name"] == "dhara_help_requested_v3"


@pytest.mark.asyncio
async def test_no_location_permission_means_no_area_or_link(env):
    db, rec, links, pushes, jr, _ = env
    await db.trusted_circle_links.update_one({"id": links["wa"]["id"]},
                                             {"$set": {"permissions.temp_location": False}})
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix="x")
    call = next(c for c in FakeMeta.calls if c["json"]["to"] == "919876543210")
    details = call["json"]["template"]["components"][0]["parameters"][3]["text"]
    assert "Indiranagar" not in details and "http" not in details


@pytest.mark.asyncio
async def test_invite_on_whatsapp_and_accept_records_consent(env):
    db, rec, links, pushes, jr, tc = env
    body = tc.InviteIn(name="Amma", phone="+91 98111 22233", email="amma@example.com")
    with patch.object(tc, "_send_invite_email", AsyncMock(return_value=False)):
        res = await tc.invite(body, user={"id": "owner-new", "name": "Priya"})
    assert res["invited_by_whatsapp"] is True
    call = FakeMeta.calls[-1]["json"]
    assert call["to"] == "919811122233" and call["template"]["name"] == "dhara_safety_invite_v3"
    params = call["template"]["components"][0]["parameters"]
    assert [p["text"] for p in params] == ["Amma", "Priya"]
    # The "View invitation" button carries only the token; the base URL is
    # fixed in WhatsApp Manager.
    token = call["template"]["components"][1]["parameters"][0]["text"]
    link = await db.trusted_circle_links.find_one({"id": res["id"]})
    assert link["contact_phone_e164"] == "+919811122233" and link.get("whatsapp_invited_at")

    page = await tc.email_invitation_page(token)
    assert "WhatsApp message on +91******2233" in page.body.decode()
    await tc.email_invitation_respond(token=token, action="accept")
    link = await db.trusted_circle_links.find_one({"id": res["id"]})
    assert link["status"] == "accepted" and link["whatsapp_consent_at"]


@pytest.mark.asyncio
async def test_app_user_invite_gets_push_and_whatsapp(env):
    db, rec, links, pushes, jr, tc = env
    await db.users.insert_one({"id": "guard-x", "phone": "9811122299", "email": "x@example.com"})
    body = tc.InviteIn(name="Ravi", phone="9811122299", email="x@example.com")
    with patch.object(tc, "_send_invite_email", AsyncMock(return_value=False)):
        res = await tc.invite(body, user={"id": "owner-new", "name": "Priya"})
    # 17 Dec 2026 (Callistus): app users get the WhatsApp invite too.
    assert res["matched_existing_user"] and res["invited_by_whatsapp"]
    assert _sent_to() == ["919811122299"] and pushes.await_count == 1


# ── Delivery reports (webhook) ───────────────────────────────────────────────

def _client(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import api.whatsapp_webhook_router as wh
    app = FastAPI()
    app.include_router(wh.router, prefix="/api")
    return TestClient(app), wh


def test_webhook_verify(monkeypatch):
    monkeypatch.setenv("WHATSAPP_VERIFY_TOKEN", "my-verify")
    c, _ = _client(monkeypatch)
    ok = c.get("/api/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "my-verify", "hub.challenge": "123"})
    assert ok.status_code == 200 and ok.text == "123"
    bad = c.get("/api/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "x", "hub.challenge": "1"})
    assert bad.status_code == 403


def _status_payload(status, code=None):
    st = {"id": "wamid.ABC", "status": status, "recipient_id": "919010128796"}
    if code:
        st["errors"] = [{"code": code, "title": "Message undeliverable",
                         "error_data": {"details": "not a WhatsApp user"}}]
    return {"entry": [{"changes": [{"value": {"statuses": [st]}}]}]}


def test_webhook_failed_status_is_stored_and_signed(monkeypatch):
    import hashlib, hmac, json
    monkeypatch.setenv("WHATSAPP_APP_SECRET", "s")
    c, wh = _client(monkeypatch)
    fake_db = type("D", (), {})()
    fake_db.whatsapp_messages = type("C", (), {"update_one": AsyncMock()})()
    with patch.object(wh, "db", fake_db):
        body = json.dumps(_status_payload("failed", 131026)).encode()
        unsigned = c.post("/api/whatsapp/webhook", content=body, headers={"content-type": "application/json"})
        assert unsigned.status_code == 401
        sig = "sha256=" + hmac.new(b"s", body, hashlib.sha256).hexdigest()
        r = c.post("/api/whatsapp/webhook", content=body,
                   headers={"content-type": "application/json", "x-hub-signature-256": sig})
    assert r.status_code == 200
    filt, upd = fake_db.whatsapp_messages.update_one.await_args.args
    assert filt == {"wamid": "wamid.ABC"}
    assert upd["$set"]["delivery_status"] == "failed" and upd["$set"]["error_code"] == 131026


def test_webhook_stop_turns_whatsapp_off(monkeypatch):
    monkeypatch.delenv("WHATSAPP_APP_SECRET", raising=False)
    c, wh = _client(monkeypatch)
    fake_db = type("D", (), {})()
    upd = AsyncMock(return_value=type("R", (), {"modified_count": 1})())
    fake_db.trusted_circle_links = type("C", (), {"update_many": upd})()
    payload = {"entry": [{"changes": [{"value": {"messages": [
        {"from": "919010128796", "type": "text", "text": {"body": "STOP"}}]}}]}]}
    with patch.object(wh, "db", fake_db):
        r = c.post("/api/whatsapp/webhook", json=payload)
    assert r.status_code == 200
    filt, change = upd.await_args.args
    assert filt == {"contact_phone_e164": "+919010128796"}
    assert change["$set"]["whatsapp_consent_at"] is None


# ── Live journey link (12 Dec 2026) ─────────────────────────────────────────

def _live_token(call):
    return call["json"]["template"]["components"][1]["parameters"][0]["text"]


async def _started_with_journey(db, rec, jr):
    await db.safety_journeys.insert_one(dict(rec, expires_at=_iso(3600),
                                             destination_lat=12.99, destination_lng=77.70,
                                             radius_meters=150,
                                             route={"points": [[12.97, 77.64], [12.99, 77.70]],
                                                    "distance_m": 8000, "duration_s": 1200}))
    await jr._notify_linked_recipients(OWNER, rec, "journey_started")
    return next(c for c in FakeMeta.calls if c["json"]["to"] == "919876543210")


@pytest.mark.asyncio
async def test_live_page_shows_the_whole_journey(env):
    import json as _json
    db, rec, links, pushes, jr, _ = env
    call = await _started_with_journey(db, rec, jr)
    tok = _live_token(call)
    d = _json.loads((await jr.guardian_live_data(tok)).body)
    assert d["phase"] == "on_the_way"   # missed only once the deadline worker says so
    assert d["name"] and d["destination"] == "Office"
    assert d["position"]["lat"] == 12.97 and d["position"]["area"] == "Indiranagar"
    assert d["destination_point"]["radius_m"] == 150
    assert len(d["route"]["points"]) == 2
    page = await jr.guardian_live_page(tok)
    assert b"Live journey" in page.body and page.headers["x-robots-tag"].startswith("noindex")


@pytest.mark.asyncio
async def test_live_page_shows_nothing_after_arrival_or_for_strangers(env):
    import json as _json
    db, rec, links, pushes, jr, _ = env
    tok = _live_token(await _started_with_journey(db, rec, jr))
    assert _json.loads((await jr.guardian_live_data("not-a-real-token")).body)["phase"] == "none"
    await db.safety_journeys.update_one({"token": rec["token"]},
                                        {"$set": {"status": "safe", "safe_at": _iso(0)}})
    # 23 Dec 2026: ended is not arrived
    assert _json.loads((await jr.guardian_live_data(tok)).body)["phase"] == "ended"
    await db.safety_journeys.update_one({"token": rec["token"]}, {"$set": {"closed_reason": "arrived"}})
    d = _json.loads((await jr.guardian_live_data(tok)).body)
    assert d["phase"] == "arrived" and "position" not in d and "route" not in d


@pytest.mark.asyncio
async def test_live_page_closes_when_location_permission_removed(env):
    import json as _json
    db, rec, links, pushes, jr, _ = env
    tok = _live_token(await _started_with_journey(db, rec, jr))
    await db.trusted_circle_links.update_one({"id": links["wa"]["id"]},
                                             {"$set": {"permissions.temp_location": False}})
    assert _json.loads((await jr.guardian_live_data(tok)).body)["phase"] == "none"


@pytest.mark.asyncio
async def test_each_person_and_journey_gets_its_own_link(env):
    db, rec, links, pushes, jr, _ = env
    await _started_with_journey(db, rec, jr)
    toks = {_live_token(c) for c in FakeMeta.calls}
    assert len(toks) == len(FakeMeta.calls) == 2
    import services.guardian_email as ge
    assert ge.live_token_for(links["wa"]["id"], "OTHER-JOURNEY") not in toks


@pytest.mark.asyncio
async def test_no_location_permission_gets_plain_started_message(env):
    db, rec, links, pushes, jr, _ = env
    await db.trusted_circle_links.update_one({"id": links["wa"]["id"]},
                                             {"$set": {"permissions.temp_location": False}})
    call = await _started_with_journey(db, rec, jr)
    assert call["json"]["template"]["name"] == "dhara_journey_started_v2"
    assert len(call["json"]["template"]["components"]) == 1


@pytest.mark.asyncio
async def test_falls_back_to_plain_template_if_live_one_is_refused(env, monkeypatch):
    db, rec, links, pushes, jr, _ = env
    orig = FakeMeta.post

    async def post(self, url, headers=None, json=None):
        FakeMeta.status = 400 if json["template"]["name"].startswith("dhara_journey_live") else 200
        return await orig(self, url, headers=headers, json=json)
    monkeypatch.setattr(FakeMeta, "post", post)
    await _started_with_journey(db, rec, jr)
    names = [(c["json"]["to"], c["json"]["template"]["name"]) for c in FakeMeta.calls]
    assert ("919876543210", "dhara_journey_started_v2") in names


@pytest.mark.asyncio
async def test_missed_checkin_link_is_the_live_page(env):
    db, rec, links, pushes, jr, _ = env
    await db.safety_journeys.insert_one(dict(rec, expires_at=_iso(3600)))
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix="m1")
    call = next(c for c in FakeMeta.calls if c["json"]["to"] == "919876543210")
    token = _live_token(call)
    import services.guardian_email as ge
    assert token == ge.live_token_for(links["wa"]["id"], rec["token"])


@pytest.mark.asyncio
async def test_v2_not_approved_falls_back_to_first_live_template(env, monkeypatch):
    db, rec, links, pushes, jr, _ = env
    orig = FakeMeta.post

    async def post(self, url, headers=None, json=None):
        FakeMeta.status = 400 if json["template"]["name"] == "dhara_journey_live_v2" else 200
        return await orig(self, url, headers=headers, json=json)
    monkeypatch.setattr(FakeMeta, "post", post)
    await _started_with_journey(db, rec, jr)
    ok = [c["json"]["template"]["name"] for c in FakeMeta.calls
          if c["json"]["to"] == "919876543210"]
    assert ok == ["dhara_journey_live_v2", "dhara_journey_live"]


@pytest.mark.asyncio
async def test_missed_v2_not_approved_falls_back_to_old_wording_with_link(env, monkeypatch):
    db, rec, links, pushes, jr, _ = env
    orig = FakeMeta.post

    async def post(self, url, headers=None, json=None):
        FakeMeta.status = 400 if json["template"]["name"].endswith("_v3") else 200
        return await orig(self, url, headers=headers, json=json)
    monkeypatch.setattr(FakeMeta, "post", post)
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix="f1")
    mine = [c["json"]["template"] for c in FakeMeta.calls if c["json"]["to"] == "919876543210"]
    assert [t["name"] for t in mine] == ["dhara_missed_checkin_v3", "dhara_missed_checkin_v2"]
    details = mine[1]["components"][0]["parameters"][3]["text"]
    assert "Indiranagar" in details and "/api/guardian/live/" in details and "112" in details


@pytest.mark.asyncio
async def test_arrived_v2_names_the_place_and_time(env):
    db, rec, links, pushes, jr, _ = env
    await jr._notify_linked_recipients(OWNER, rec, "arrival_confirmed")
    call = next(c for c in FakeMeta.calls if c["json"]["to"] == "919876543210")
    tpl = call["json"]["template"]
    assert tpl["name"] == "dhara_arrived_safe_v3" and len(tpl["components"]) == 1
    texts = [p["text"] for p in tpl["components"][0]["parameters"]]
    assert texts[:3] == ["there", "Priya", "Office"] and " on " in texts[3]


@pytest.mark.asyncio
async def test_help_without_location_uses_old_wording(env):
    db, rec, links, pushes, jr, _ = env
    await db.trusted_circle_links.update_one({"id": links["wa"]["id"]},
                                             {"$set": {"permissions.temp_location": False}})
    await jr._notify_linked_recipients(OWNER, rec, "help_requested", idempotency_suffix="h2")
    call = next(c for c in FakeMeta.calls if c["json"]["to"] == "919876543210")
    assert call["json"]["template"]["name"] == "dhara_help_requested_v2"


@pytest.mark.asyncio
async def test_invite_v2_not_approved_falls_back_to_link_in_text(env, monkeypatch):
    db, rec, links, pushes, jr, tc = env
    orig = FakeMeta.post

    async def post(self, url, headers=None, json=None):
        FakeMeta.status = 400 if json["template"]["name"].endswith(("_v2", "_v3")) else 200
        return await orig(self, url, headers=headers, json=json)
    monkeypatch.setattr(FakeMeta, "post", post)
    body = tc.InviteIn(name="Amma", phone="+91 98111 22244", email="amma2@example.com")
    with patch.object(tc, "_send_invite_email", AsyncMock(return_value=False)):
        res = await tc.invite(body, user={"id": "owner-new2", "name": "Priya"})
    assert res["invited_by_whatsapp"] is True
    call = FakeMeta.calls[-1]["json"]["template"]
    assert call["name"] == "dhara_safety_invite"
    assert "/api/trusted-circle/invitation/email/" in call["components"][0]["parameters"][2]["text"]


# ── Number registration from the admin page (17 Dec 2026) ───────────────────

@pytest.mark.asyncio
async def test_register_number_checks_input_and_calls_meta(monkeypatch):
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "tok")
    calls = []

    async def fake_graph(method, path, **kw):
        calls.append((method, path, kw))
        return 200, {"success": True}
    monkeypatch.setattr(wa, "_graph", fake_graph)
    assert (await wa.register_number("abc", "123456"))["ok"] is False
    assert (await wa.register_number("1568408763011655", "12345"))["ok"] is False
    assert not calls
    res = await wa.register_number("1568408763011655", "123456")
    assert res == {"ok": True}
    assert calls[0][:2] == ("POST", "1568408763011655/register")
    assert calls[0][2]["json"] == {"messaging_product": "whatsapp", "pin": "123456"}


@pytest.mark.asyncio
async def test_register_number_reports_meta_refusal(monkeypatch):
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "tok")

    async def fake_graph(method, path, **kw):
        return 400, {"error": {"code": 133005, "message": "Two step verification PIN mismatch"}}
    monkeypatch.setattr(wa, "_graph", fake_graph)
    res = await wa.register_number("1568408763011655", "123456")
    assert res["ok"] is False and res["error_code"] == 133005 and "PIN" in res["error"]


def test_admin_register_needs_key(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import api.admin_dashboard_router as adr
    monkeypatch.setenv("ADMIN_KEY", "k" * 20)
    app = FastAPI(); app.include_router(adr.router, prefix="/api")
    c = TestClient(app)
    r = c.post("/api/admin/dash/whatsapp/register", json={"phone_number_id": "1", "pin": "123456"})
    assert r.status_code == 401
    page = c.get("/api/admin/whatsapp-number")
    assert page.status_code == 200 and "Register a WhatsApp number" in page.text
    assert page.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_token_info_never_returns_the_token(monkeypatch):
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "SECRET-TOKEN-123")

    async def fake_graph(method, path, **kw):
        assert path == "debug_token"
        return 200, {"data": {"is_valid": True, "app_id": "1", "type": "SYSTEM_USER",
                              "scopes": ["whatsapp_business_messaging"]}}
    monkeypatch.setattr(wa, "_graph", fake_graph)
    res = await wa.token_info()
    assert res["ok"] and res["type"] == "SYSTEM_USER" and res["token_length"] == 16
    assert "SECRET-TOKEN-123" not in str(res)


@pytest.mark.asyncio
async def test_app_user_who_said_yes_gets_push_and_whatsapp(env):
    """17 Dec 2026 (Callistus): everyone gets both, always, no switches."""
    db, rec, links, pushes, jr, _ = env
    # Accepted in the app before 17 Dec: no consent recorded, never said STOP.
    await db.trusted_circle_links.update_one(
        {"id": links["app"]["id"]}, {"$set": {"whatsapp_stopped_at": None}})
    sfx = rec["expected_checkin_at"]
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix=sfx)
    await jr._notify_linked_recipients(OWNER, rec, "missed_checkin", idempotency_suffix=sfx)
    assert "919123456780" in _sent_to()
    assert _sent_to().count("919123456780") == 1                         # once, even on retry
    assert pushes.await_count == 1                                       # and the push, once


@pytest.mark.asyncio
async def test_ended_early_never_says_arrived_on_whatsapp(env):
    db, rec, links, pushes, jr, _ = env
    await jr._notify_linked_recipients(OWNER, rec, "journey_completed")
    names = {c["json"]["template"]["name"] for c in FakeMeta.calls}
    assert names == {"dhara_sharing_ended"}
    # already told that she stopped sharing: not the same message twice
    FakeMeta.calls.clear()
    link = await db.trusted_circle_links.find_one({"contact_phone_e164": {"$ne": None}})
    assert await jr._whatsapp_linked_recipient(
        link, {**rec, "sharing_revoked_at": _iso(0)}, "Priya", "journey_completed", number="+919876543210") is False
    assert FakeMeta.calls == []
