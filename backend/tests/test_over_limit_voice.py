"""Voice after the daily limit: a spoken emergency must get as far as a typed
one, its answer must be read out, and the extra clips must stay bounded.
Unit tests — no network, no real DB, no speech provider call."""
import asyncio
import io
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import dependencies as deps  # noqa: E402
import api.chat_router as cr  # noqa: E402
from services import google_stt, google_tts  # noqa: E402

USER = {"id": "u1", "is_pro": False}
CLIP = b"RIFF\x00\x00\x00\x00WAVE" + b"\x00" * 2048


class _Usage:
    def __init__(self):
        self.counts = {}

    async def find_one_and_update(self, key, update, **_):
        k = tuple(sorted(key.items()))
        self.counts[k] = self.counts.get(k, 0) + update["$inc"]["count"]
        return {"count": self.counts[k]}

    async def update_one(self, *a, **k):
        pass


class _Messages:
    def __init__(self):
        self.rows = []

    def add(self, content, minutes_ago=0, role="user", user_id="u1"):
        ts = (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat()
        self.rows.append({"user_id": user_id, "role": role, "content": content, "timestamp": ts})

    def find(self, q, _projection):
        self.found = [r for r in self.rows if r["user_id"] == q["user_id"] and r["role"] == q["role"]
                      and r["timestamp"] >= q["timestamp"]["$gte"]]
        return self

    def sort(self, field, direction):
        self.found.sort(key=lambda r: r[field], reverse=direction < 0)
        return self

    async def to_list(self, n):
        return self.found[:n]


class _Db:
    def __init__(self):
        self.usage_daily = _Usage()
        self.messages = _Messages()


@pytest.fixture
def world(monkeypatch):
    db, heard = _Db(), []
    monkeypatch.setattr(deps, "db", db)
    monkeypatch.setattr(cr, "db", db)
    # Both limits are off by default (28 Dec 2026); this is about when they are on.
    monkeypatch.setattr(deps, "PRO_PLAN_ENABLED", True)
    monkeypatch.setattr(deps, "APP_DAILY_CAP_ENABLED", True)
    monkeypatch.setattr(deps, "FREE_DAILY_QUERIES", 2)
    monkeypatch.setattr(deps, "OVER_LIMIT_VOICE_CLIPS", 3)

    async def _stt(data, language, max_seconds=None):
        heard.append(max_seconds)
        return "he is going to kill me right now"

    async def _tts(text, language):
        return b"mp3"

    monkeypatch.setattr(google_stt, "configured", lambda: True)
    monkeypatch.setattr(google_stt, "transcribe", _stt)
    monkeypatch.setattr(google_tts, "synthesize", _tts)
    return db, heard


def _speak(user=USER):
    f = UploadFile(file=io.BytesIO(CLIP), filename="a.wav", headers=Headers({"content-type": "audio/wav"}))
    return asyncio.run(cr.transcribe(audio=f, language="en", capture=None, user=user))


def _read_aloud(user=USER):
    return asyncio.run(cr.tts(cr.TTSIn(text="Call 112 now.", group="m1", chunk_index=0), user))


def _use_up_the_day():
    for _ in range(2):
        asyncio.run(deps.meter_llm_use(USER, "question"))


def test_spoken_emergency_at_the_limit_comes_back_as_text(world):
    _db, heard = world
    _speak()
    _speak()
    text = _speak()["text"]
    assert cr._is_immediate_danger(text)          # what /chat/stream lets past the limit
    assert heard == [None, None, cr.OVER_LIMIT_VOICE_SECONDS]   # only the extra clip is shortened


def test_per_person_ceiling_without_a_paid_plan(world, monkeypatch):
    monkeypatch.setattr(deps, "PRO_PLAN_ENABLED", False)
    monkeypatch.setattr(deps, "PERSON_DAILY_LLM_CALLS", 1)
    _speak()
    assert _speak()["text"]
    assert world[1] == [None, cr.OVER_LIMIT_VOICE_SECONDS]


def test_no_limit_at_all_when_limits_are_off(world, monkeypatch):
    monkeypatch.setattr(deps, "PRO_PLAN_ENABLED", False)
    monkeypatch.setattr(deps, "APP_DAILY_CAP_ENABLED", False)
    for _ in range(10):
        _speak()
        assert _read_aloud().media_type == "audio/mpeg"
    assert set(world[1]) == {None}


def test_extra_clips_run_out(world):
    _db, heard = world
    _use_up_the_day()
    for _ in range(3):
        _speak()
    with pytest.raises(HTTPException) as e:
        _speak()
    assert e.value.status_code == 429 and e.value.detail["limit"] is True
    assert len(heard) == 3                        # the refused clip cost nothing


def test_extra_clips_have_an_app_wide_ceiling(world, monkeypatch):
    monkeypatch.setattr(deps, "APP_OVER_LIMIT_VOICE_CLIPS", 1)
    monkeypatch.setattr(deps, "FREE_DAILY_QUERIES", 0)
    _speak({"id": "a"})
    with pytest.raises(HTTPException) as e:
        _speak({"id": "b"})
    assert e.value.status_code == 429


def test_spoken_emergency_when_the_whole_app_is_paused(world, monkeypatch):
    monkeypatch.setattr(deps, "APP_DAILY_LLM_CALLS", 0)
    assert _speak()["text"]
    assert _speak({"id": "pro", "is_pro": True})["text"]


@pytest.mark.parametrize("question", ["he is going to kill me right now", "help me"])
def test_emergency_answer_is_read_out_at_the_limit(world, question):
    db, _ = world
    _use_up_the_day()
    db.messages.add(question)
    db.messages.add("What is a will?")            # a later ordinary question changes nothing
    assert _read_aloud().media_type == "audio/mpeg"


def test_ordinary_answer_is_still_refused_at_the_limit(world):
    db, _ = world
    _use_up_the_day()
    db.messages.add("What is a will?")
    db.messages.add("he is going to kill me right now", minutes_ago=45)
    db.messages.add("he is going to kill me right now", role="assistant")
    db.messages.add("he is going to kill me right now", user_id="someone-else")
    with pytest.raises(HTTPException) as e:
        _read_aloud()
    assert e.value.status_code == 429


def test_max_seconds_shortens_what_is_sent(monkeypatch):
    sent = []

    async def _recognize(_client, pcm, _langs):
        sent.append(len(pcm))
        return "words"

    monkeypatch.setattr(google_stt, "configured", lambda: True)
    monkeypatch.setattr(google_stt, "http_client", lambda: None)
    monkeypatch.setattr(google_stt, "decode_to_pcm16k", lambda _d: b"\x01" * google_stt._BYTES_PER_SECOND * 300)
    monkeypatch.setattr(google_stt, "_recognize", _recognize)
    asyncio.run(google_stt.transcribe(b"x", "en", 60))
    assert sum(sent) == 60 * google_stt._BYTES_PER_SECOND
    sent.clear()
    asyncio.run(google_stt.transcribe(b"x", "en"))
    assert sum(sent) == 300 * google_stt._BYTES_PER_SECOND
