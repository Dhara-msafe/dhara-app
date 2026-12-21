"""Unit tests for rag_retrieval — no Atlas, no Vertex: fake embedder + fake db.

Run alone (the suite's conftest needs a live QA backend):
    cd backend && python -m pytest -c /dev/null --noconftest -p no:cacheprovider tests/test_rag_retrieval.py
"""
import asyncio
import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import rag_retrieval as rag  # noqa: E402

CORE = next(iter(rag.CORE_ACTS)) if rag.CORE_ACTS else "CORE_ACT"
OTHER = "AC_CEN_99_99_00001_000000_0000000000000"


def run(coro):
    return asyncio.run(coro)


# ── fakes ────────────────────────────────────────────────────────────────────

class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, n):
        return self.rows[:n]


class _Coll:
    def __init__(self, rows=None, first=None):
        self.rows, self.first, self.pipelines = rows or [], first, []

    def aggregate(self, pipeline):
        self.pipelines.append(pipeline)
        return _Cursor(self.rows)

    def find(self, q, proj=None):
        ids = set(q["_id"]["$in"])
        return _Cursor([r for r in self.rows if r["_id"] in ids])

    async def find_one(self, *a, **k):
        return self.first


class _DB:
    def __init__(self, chunks, sections, model=rag.MODEL, dims=rag.DIMS):
        self.c = {
            rag.COLLECTION: _Coll(chunks, {"model": model, "dims": dims}),
            "legal_sections": _Coll(sections),
            "judicial_invalidations": _Coll([], None),
        }

    def __getitem__(self, name):
        return self.c[name]

    def __getattr__(self, name):
        return self.c[name]


def _section(sid, act_id, num, name="Some Act"):
    return {"_id": sid, "act_id": act_id, "act_name": name, "section_number": num,
            "section_heading": "h", "section_text": "t", "jurisdiction": "CENTRAL"}


@pytest.fixture(autouse=True)
def _reset(monkeypatch):
    rag._cache.clear()
    rag._breaker.failures = 0
    for k in rag._counters:
        rag._counters[k] = 0
    monkeypatch.setattr(rag, "_ready", True)
    monkeypatch.setenv("RAG_ENABLED", "on")
    monkeypatch.delenv("RAG_QA_USERS", raising=False)
    for k in ("RAG_FLOOR", "RAG_MAX_HITS", "RAG_CORE_BOOST", "RAG_TIMEOUT_S"):
        monkeypatch.delenv(k, raising=False)

    async def fake_embed(text):
        return [1.0] + [0.0] * (rag.DIMS - 1)
    monkeypatch.setattr(rag, "_embedder", fake_embed)
    yield


# ── switch ───────────────────────────────────────────────────────────────────

def test_off_by_default(monkeypatch):
    monkeypatch.delenv("RAG_ENABLED", raising=False)
    assert rag.mode() == "off"
    assert rag.enabled_for("u1") is False
    hits, meta = run(rag.retrieve_vector(_DB([], []), "anything", user_id="u1"))
    assert hits == [] and meta["status"] == "disabled"


def test_qa_mode_only_allowlisted(monkeypatch):
    monkeypatch.setenv("RAG_ENABLED", "qa")
    monkeypatch.setenv("RAG_QA_USERS", "qa-1, qa-2")
    assert rag.enabled_for("qa-2") is True
    assert rag.enabled_for("real-user") is False
    assert rag.enabled_for(None) is False


def test_not_ready_means_off(monkeypatch):
    monkeypatch.setattr(rag, "_ready", False)
    assert rag.enabled_for("u1") is False


# ── model check ──────────────────────────────────────────────────────────────

def test_verify_index_rejects_other_model(monkeypatch):
    monkeypatch.setattr("services.llm_client.gemini_mode", lambda: "vertex")
    assert run(rag.verify_index(_DB([], [], model="text-embedding-3-small"))) is False
    assert "mismatch" in rag._ready_reason
    assert run(rag.verify_index(_DB([], [], dims=512))) is False
    assert run(rag.verify_index(_DB([], []))) is True


def test_verify_index_needs_vertex(monkeypatch):
    monkeypatch.setattr("services.llm_client.gemini_mode", lambda: "api_key")
    assert run(rag.verify_index(_DB([], []))) is False


# ── citation lane ────────────────────────────────────────────────────────────

@pytest.mark.parametrize("q", ["what is BNS section 85", "Article 21", "explain sec 498A"])
def test_citation_questions_skip_vectors(q):
    hits, meta = run(rag.retrieve_vector(_DB([], []), q, user_id="u"))
    assert meta["status"] == "citation" and hits == []


# ── retrieval, floor, filters ────────────────────────────────────────────────

def test_returns_shaped_hits_and_collapses_chunks():
    chunks = [
        {"section_id": "s1", "act_id": OTHER, "score": 0.85},
        {"section_id": "s1", "act_id": OTHER, "score": 0.83},   # second chunk of s1
        {"section_id": "s2", "act_id": OTHER, "score": 0.81},
    ]
    db = _DB(chunks, [_section("s1", OTHER, "13"), _section("s2", OTHER, "11")])
    hits, meta = run(rag.retrieve_vector(db, "parents forcing me to marry at 16", "MH", user_id="u"))
    assert meta["status"] == "ok"
    assert [h["section_number"] for h in hits] == ["13", "11"]
    h = hits[0]
    for k in ("act_name", "section_text", "dead_warning", "judicial_flag", "is_anchored", "badge"):
        assert k in h                       # same shape as corpus_db hits
    assert h["source"] == "vector" and h["is_anchored"] is False
    vs = db[rag.COLLECTION].pipelines[0][0]["$vectorSearch"]
    assert vs["filter"]["is_dead_law"] == {"$ne": True}
    assert set(vs["filter"]["jurisdiction"]["$in"]) == {"CENTRAL", "Maharashtra"}
    assert "act_id" not in vs["filter"]     # never an Act filter


def test_abstain_below_floor():
    db = _DB([{"section_id": "s1", "act_id": OTHER, "score": 0.70}], [_section("s1", OTHER, "1")])
    hits, meta = run(rag.retrieve_vector(db, "foreign divorce law", user_id="u"))
    assert hits == [] and meta["status"] == "abstain" and meta["top_score"] == 0.7


def test_core_boost_breaks_near_ties_only():
    near = [{"section_id": "a", "act_id": OTHER, "score": 0.846},
            {"section_id": "b", "act_id": CORE, "score": 0.842}]
    ranked, _ = rag.rank_sections([dict(x) for x in near], 0.79, 0.01)
    assert ranked[0]["section_id"] == "b"           # tie → core Act first
    clear = [{"section_id": "a", "act_id": OTHER, "score": 0.871},
             {"section_id": "b", "act_id": CORE, "score": 0.842}]
    ranked, _ = rag.rank_sections([dict(x) for x in clear], 0.79, 0.01)
    assert ranked[0]["section_id"] == "a"           # clearly better non-core still wins
    weak = [{"section_id": "b", "act_id": CORE, "score": 0.785}]
    assert rag.rank_sections([dict(x) for x in weak], 0.79, 0.01)[1] == "abstain"  # boost never beats the floor


def test_zero_boost_treats_all_equal():
    near = [{"section_id": "a", "act_id": OTHER, "score": 0.846},
            {"section_id": "b", "act_id": CORE, "score": 0.842}]
    ranked, _ = rag.rank_sections([dict(x) for x in near], 0.79, 0.0)
    assert ranked[0]["section_id"] == "a"


# ── failures fall back ───────────────────────────────────────────────────────

def test_timeout_falls_back(monkeypatch):
    async def slow(text):
        await asyncio.sleep(1)
        return [1.0] * rag.DIMS
    monkeypatch.setattr(rag, "_embedder", slow)
    hits, meta = run(_with_timeout(0.1))
    assert hits == [] and meta["status"] == "timeout"


async def _with_timeout(t):
    os.environ["RAG_TIMEOUT_S"] = str(t)
    try:
        return await rag.retrieve_vector(_DB([], []), "slow question", user_id="u")
    finally:
        os.environ.pop("RAG_TIMEOUT_S", None)


class _HttpErr(Exception):
    def __init__(self, code):
        self.code = code


def test_retries_once_on_5xx_not_on_429(monkeypatch):
    calls = {"n": 0}

    async def flaky(text):
        calls["n"] += 1
        if calls["n"] == 1:
            raise _HttpErr(503)
        return [1.0] + [0.0] * (rag.DIMS - 1)
    monkeypatch.setattr(rag, "_embedder", flaky)
    vec, outcome = run(rag.embed_query("q1"))
    assert outcome == "ok" and calls["n"] == 2

    calls["n"] = 0

    async def quota(text):
        calls["n"] += 1
        raise _HttpErr(429)
    monkeypatch.setattr(rag, "_embedder", quota)
    vec, outcome = run(rag.embed_query("q2"))
    assert vec is None and outcome == "error" and calls["n"] == 1


def test_breaker_opens_after_failures(monkeypatch):
    async def boom(text):
        raise _HttpErr(400)
    monkeypatch.setattr(rag, "_embedder", boom)
    for i in range(rag._breaker.threshold):
        run(rag.embed_query(f"q{i}"))
    assert run(rag.embed_query("another"))[1] == "breaker"


def test_cache_hit_and_no_text_stored():
    run(rag.embed_query("Is dowry illegal?"))
    vec, outcome = run(rag.embed_query("  is DOWRY illegal? "))
    assert outcome == "cache"
    assert all("dowry" not in k.lower() for k in rag._cache)    # keys are hashes


# ── hybrid merge ─────────────────────────────────────────────────────────────

def _h(act, sec, anchored=False, src=None):
    d = {"act_id": act, "act_name": act, "section_number": sec, "is_anchored": anchored}
    if src:
        d["source"] = src
    return d


def test_merge_order_and_dedup():
    text = [_h("BNS", "85", anchored=True), _h("POLICE", "30"), _h("PCMA", "13")]
    vec = [_h("PCMA", "11", src="vector"), _h("PCMA", "13", src="vector")]
    out = rag.merge_db_hits(text, vec, 3)
    keys = [(h["act_id"], h["section_number"]) for h in out]
    assert keys == [("BNS", "85"), ("PCMA", "13"), ("PCMA", "11")]   # anchored, agreed, vector
    assert out[1].get("corroborated") is True
    assert ("POLICE", "30") not in keys     # unanchored text alone is dropped


def test_merge_cap_never_drops_anchored():
    text = [_h("A", "1", True), _h("B", "2", True), _h("C", "3", True)]
    vec = [_h("D", "4", src="vector")]
    out = rag.merge_db_hits(text, vec, 2)
    assert [h["act_id"] for h in out] == ["A", "B", "C"]


def test_defaults_from_evaluation():
    cfg = rag.settings()
    assert (cfg["floor"], cfg["core_boost"], cfg["max_hits"]) == (0.80, 0.02, 3)


def test_vector_uses_users_own_words():
    assert rag.vector_query_text("is it a good idea to invest in gold", "financial investment advice", False) \
        == "is it a good idea to invest in gold"
    # non-Latin script: use the existing English translation
    assert rag.vector_query_text("\u0c28\u0c3e \u0c2d\u0c30\u0c4d\u0c24", "my husband hits me", True) == "my husband hits me"
    assert rag.vector_query_text("   ", "fallback text", False) == "fallback text"


def test_qa_users_from_dashboard_and_env(monkeypatch):
    """21 Dec 2026: QA testers added on the admin dashboard count as well as
    RAG_QA_USERS, and the dashboard list can be replaced without a restart."""
    monkeypatch.setenv("RAG_QA_USERS", "env-1")
    rag.set_dashboard_qa_users(["dash-1"])
    try:
        assert rag.is_qa_user("env-1") and rag.is_qa_user("dash-1")
        assert not rag.is_qa_user("someone-else")
        rag.set_dashboard_qa_users([])
        assert not rag.is_qa_user("dash-1") and rag.is_qa_user("env-1")
    finally:
        rag.set_dashboard_qa_users([])


def test_qa_record_all_env_and_dashboard_override(monkeypatch):
    """21 Dec 2026: QA mode for the whole app (RAG_QA_ALL); the dashboard
    switch wins once used."""
    monkeypatch.delenv("RAG_QA_USERS", raising=False)
    rag.set_dashboard_qa_users([])
    try:
        rag.set_record_all(None)
        monkeypatch.setenv("RAG_QA_ALL", "on")
        assert rag.is_qa_user("guest-123") and not rag.is_qa_user("")
        rag.set_record_all(False)
        assert not rag.is_qa_user("guest-123")
        monkeypatch.setenv("RAG_QA_ALL", "off")
        rag.set_record_all(True)
        assert rag.is_qa_user("anyone")
    finally:
        rag.set_record_all(None)
