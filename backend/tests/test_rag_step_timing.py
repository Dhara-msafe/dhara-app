"""Step times for Ask answers (21 Dec 2026): where an answer's seconds go.

RAG records embed / vector search / fetch times; chat_router adds the text
search, the extra wait for RAG, the model and the whole answer; the admin
dashboard shows typical and slow times. Numbers only, never text.

Run alone (the suite's conftest needs a live QA backend):
    cd backend && python -m pytest -c /dev/null --noconftest -p no:cacheprovider tests/test_rag_step_timing.py
"""
import asyncio
import os
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
for k, v in (("MONGO_URL", "mongodb://localhost:27017"), ("DB_NAME", "test_timing"), ("JWT_SECRET", "x")):
    os.environ.setdefault(k, v)

import rag_retrieval as rag  # noqa: E402
from tests.test_rag_retrieval import _DB, _section, OTHER  # noqa: E402


def run(coro):
    return asyncio.run(coro)


@pytest.fixture(autouse=True)
def _rag_on(monkeypatch):
    rag._cache.clear() if hasattr(rag, "_cache") else None
    monkeypatch.setattr(rag, "_ready", True)
    monkeypatch.setenv("RAG_ENABLED", "on")
    for k in ("RAG_FLOOR", "RAG_MAX_HITS", "RAG_CORE_BOOST", "RAG_TIMEOUT_S"):
        monkeypatch.delenv(k, raising=False)
    rag._breaker.__init__() if hasattr(rag._breaker, "__init__") else None

    async def slow_embed(text):
        await asyncio.sleep(0.06)
        return [1.0] + [0.0] * (rag.DIMS - 1)
    monkeypatch.setattr(rag, "_embedder", slow_embed)


def test_ok_search_records_each_step():
    db = _DB([{"section_id": "s1", "act_id": OTHER, "score": 0.85}], [_section("s1", OTHER, "13")])
    hits, meta = run(rag.retrieve_vector(db, "my landlord keeps my deposit, timing test one", user_id="u"))
    assert meta["status"] == "ok" and hits
    for k in ("embed_ms", "search_ms", "fetch_ms"):
        assert isinstance(meta[k], int) and meta[k] >= 0
    assert meta["embed_ms"] >= 50                      # the slow fake embedder shows up where it belongs
    assert meta["embed_ms"] + meta["search_ms"] + meta["fetch_ms"] <= meta["ms"] + 3


def test_abstain_has_embed_and_search_but_no_fetch():
    db = _DB([{"section_id": "s1", "act_id": OTHER, "score": 0.70}], [_section("s1", OTHER, "1")])
    _, meta = run(rag.retrieve_vector(db, "nothing close enough, timing test two", user_id="u"))
    assert meta["status"] == "abstain"
    assert "embed_ms" in meta and "search_ms" in meta and "fetch_ms" not in meta


def test_repeat_question_is_marked_cached():
    db = _DB([{"section_id": "s1", "act_id": OTHER, "score": 0.85}], [_section("s1", OTHER, "13")])
    run(rag.retrieve_vector(db, "same question twice for the cache", user_id="u"))
    _, meta = run(rag.retrieve_vector(db, "same question twice for the cache", user_id="u"))
    assert meta.get("cached") is True and meta["embed_ms"] < 50


def test_timing_record_steps_add_up():
    from api.chat_router import _timing_record
    t0 = time.monotonic() - 5.0
    t = {"prep_ms": 300, "text_ms": 900, "waited_for_rag_ms": 2200,
         "t_found": t0 + 3.4, "t_model": t0 + 3.5, "t_model_done": t0 + 4.9, "first_token_ms": 600}
    meta = {"ms": 3100, "embed_ms": 400, "search_ms": 2500, "fetch_ms": 200, "cached": False}
    out = _timing_record(t, meta, t0)
    assert out["build_ms"] == 100 and out["model_ms"] == 1400
    assert 4990 <= out["total_ms"] <= 5200 and out["after_ms"] >= 90
    assert out["embed_cached"] is False and out["search_ms"] == 2500
    assert all(isinstance(v, (int, bool)) for v in out.values())    # numbers only, never text


def test_timing_record_skips_steps_that_did_not_happen():
    from api.chat_router import _timing_record
    out = _timing_record({}, {"status": "disabled"}, time.monotonic())
    assert set(out) == {"embed_cached", "total_ms"}


def test_dashboard_summary_typical_slow_and_cache():
    from api.admin_dashboard_router import timing_summary
    rows = [{"search_ms": v, "embed_ms": 400, "embed_cached": False} for v in (100, 200, 300, 400, 5000)]
    rows.append({"search_ms": 250, "embed_ms": 1, "embed_cached": True})   # cache: not a Google call
    rows.append({})                                                         # an old record
    s = timing_summary(rows)
    assert s["search_ms"]["n"] == 6 and s["search_ms"]["median"] == 250 and s["search_ms"]["max"] == 5000
    assert s["embed_ms"]["n"] == 5 and s["embed_ms"]["median"] == 400
    assert "model_ms" not in s


def test_wiring_saved_and_shown():
    chat = (ROOT / "api/chat_router.py").read_text(encoding="utf-8")
    dash = (ROOT / "api/admin_dashboard_router.py").read_text(encoding="utf-8")
    page = (ROOT / "admin_dashboard/index.html").read_text(encoding="utf-8")
    assert '"timing": _timing_record(_timing, _rag_meta, _t_start)' in chat
    assert '_timed("text", db_retrieve(' in chat and '_timed("rag", rag.retrieve_vector(' in chat
    assert '"timing": rm.get("timing") or {}' in dash
    assert '"timing_summary": timing_summary(' in dash
    assert "timeCell(r)" in page and "timingCard" in page
