"""Exact re-scoring of RAG candidates (28 Dec 2026).

The Atlas index is compressed (scalar quantization, 24 Dec) for speed on Flex;
Atlas's own scores are then slightly off. rag_retrieval re-scores each returned
chunk from its full stored vector, on the 0..1 scale the 0.80 floor was tuned on.

Run alone (the suite's conftest needs a live QA backend):
    cd backend && python -m pytest -c /dev/null --noconftest -p no:cacheprovider tests/test_rag_exact_rescore.py
"""
import asyncio
import math
import os
import struct
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
for k, v in (("MONGO_URL", "mongodb://localhost:27017"), ("DB_NAME", "test_rescore"), ("JWT_SECRET", "x")):
    os.environ.setdefault(k, v)

from bson.binary import Binary  # noqa: E402

import rag_retrieval as rag  # noqa: E402
from tests.test_rag_retrieval import _DB, _section, OTHER  # noqa: E402


def binvec(v):
    """Same bytes scripts/rag/embed.py stores: dtype 0x27, padding, float32 LE."""
    return Binary(bytes([0x27, 0x00]) + struct.pack(f"<{len(v)}f", *v), 9)


def unit(i, n=8):
    v = [0.0] * n
    v[i] = 1.0
    return v


def test_reads_the_stored_binary_vector_and_plain_arrays():
    v = [0.5, -0.25, 1.0, 0.125]
    assert rag._vec_from_stored(binvec(v)) == v
    assert rag._vec_from_stored([1, 2, 3]) == [1.0, 2.0, 3.0]
    assert rag._vec_from_stored(None) is None
    assert rag._vec_from_stored(Binary(b"\x10\x00abcd", 9)) is None     # not float32


def test_score_is_atlas_cosine_scale():
    q = [1.0, 0.0]
    qn = 1.0
    assert rag._atlas_cosine_score(q, qn, [1.0, 0.0]) == pytest.approx(1.0)    # same direction
    assert rag._atlas_cosine_score(q, qn, [0.0, 1.0]) == pytest.approx(0.5)    # unrelated
    assert rag._atlas_cosine_score(q, qn, [-1.0, 0.0]) == pytest.approx(0.0)   # opposite
    c = math.cos(math.radians(60))
    assert rag._atlas_cosine_score(q, qn, [c, math.sin(math.radians(60))]) == pytest.approx((1 + c) / 2)
    assert rag._atlas_cosine_score(q, qn, [1.0]) is None                       # wrong length


def test_rescore_replaces_atlas_score_and_reorders():
    q = [1.0, 0.0]
    near = [0.9, math.sqrt(1 - 0.81)]        # cos 0.9  -> 0.95
    far = [0.6, 0.8]                         # cos 0.6  -> 0.80
    chunks = [
        {"section_id": "far", "score": 0.97, "embedding": binvec(far)},     # Atlas over-scored it
        {"section_id": "near", "score": 0.78, "embedding": binvec(near)},   # Atlas under-scored it
        {"section_id": "odd", "score": 0.81, "embedding": "not a vector"},  # unreadable: keeps 0.81
    ]
    n = rag._rescore(chunks, q)
    assert n == 2
    assert [c["section_id"] for c in chunks] == ["near", "odd", "far"]
    assert chunks[0]["score"] == pytest.approx(0.95, abs=1e-6) and chunks[0]["score_atlas"] == 0.78
    assert chunks[1]["score"] == 0.81 and "score_atlas" not in chunks[1]
    assert chunks[2]["score"] == pytest.approx(0.80, abs=1e-6)
    assert all("embedding" not in c for c in chunks)                     # big field never travels on


def test_search_asks_for_vectors_only_when_rescoring(monkeypatch):
    q = unit(0)
    chunk = {"section_id": "s1", "act_id": OTHER, "score": 0.70, "embedding": binvec(unit(0))}
    db = _DB([dict(chunk)], [_section("s1", OTHER, "13")])
    cfg = dict(rag.settings(), exact_rescore=True)
    out = asyncio.run(rag._search_chunks(db, q, ["CENTRAL"], cfg))
    proj = db.c[rag.COLLECTION].pipelines[-1][1]["$project"]
    assert proj.get("embedding") == 1 and out[0]["score"] == pytest.approx(1.0) and cfg["_rescored"] == 1

    db2 = _DB([dict(chunk)], [_section("s1", OTHER, "13")])
    cfg2 = dict(rag.settings(), exact_rescore=False)
    out2 = asyncio.run(rag._search_chunks(db2, q, ["CENTRAL"], cfg2))
    proj2 = db2.c[rag.COLLECTION].pipelines[-1][1]["$project"]
    assert "embedding" not in proj2 and out2[0]["score"] == 0.70 and "embedding" not in out2[0]


def test_switch_reads_the_setting(monkeypatch):
    monkeypatch.delenv("RAG_EXACT_RESCORE", raising=False)
    assert rag.settings()["exact_rescore"] is True
    monkeypatch.setenv("RAG_EXACT_RESCORE", "off")
    assert rag.settings()["exact_rescore"] is False


def test_borderline_section_kept_again_end_to_end(monkeypatch):
    """The stalking case: Atlas (compressed) says 0.785, the exact score is above
    the 0.80 floor -> RAG keeps the section instead of abstaining."""
    monkeypatch.setattr(rag, "_ready", True)
    monkeypatch.setenv("RAG_ENABLED", "on")
    monkeypatch.delenv("RAG_EXACT_RESCORE", raising=False)
    target_cos = 2 * 0.809 - 1                       # Atlas scale 0.809
    q = [1.0] + [0.0] * (rag.DIMS - 1)
    stored = [target_cos, math.sqrt(1 - target_cos ** 2)] + [0.0] * (rag.DIMS - 2)

    async def emb(text):
        return q
    monkeypatch.setattr(rag, "_embedder", emb)
    rag._cache.clear()
    db = _DB([{"section_id": "s78", "act_id": OTHER, "score": 0.785, "embedding": binvec(stored)}],
             [_section("s78", OTHER, "78")])
    hits, meta = asyncio.run(rag.retrieve_vector(db, "someone keeps following me (rescore test)", user_id="u"))
    assert meta["status"] == "ok" and meta["rescored"] == 1
    assert meta["top_score"] == pytest.approx(0.809, abs=1e-4)
    assert hits and str(hits[0].get("section_number") or hits[0].get("section")) == "78"
