"""Vector retrieval (RAG) for Ask DHARA — Atlas Vector Search over Gemini embeddings.

What this adds
--------------
A third retrieval source beside the curated Python corpus (`corpus.py`) and the
MongoDB full-text search (`corpus_db.retrieve_db`). It finds sections by meaning,
not by shared words, across the WHOLE corpus (no Act is dropped).

Its hits use the SAME dict shape as `corpus_db.retrieve_db` (built by
`corpus_db._shape`), so they pass through every downstream guard unchanged:
dead-law warning (G1), judicial flag (G2), badge (G3), the emergency DV filter,
run_post_retrieval, and the citations box the app shows under the answer.

Same model on both sides
------------------------
The corpus was embedded by `scripts/rag/embed.py` with gemini-embedding-001 on
Vertex AI, 1536 dims, task RETRIEVAL_DOCUMENT, L2-normalised. Questions are
embedded here with the SAME model and dims, task RETRIEVAL_QUERY, L2-normalised.
`verify_index()` reads the model/dims stored on the vectors at startup and turns
RAG off if they do not match this configuration.

Switch (env)
------------
RAG_ENABLED   off (default) | qa | on
              qa = only the account ids in RAG_QA_USERS get vector retrieval.
Everything else falls back to today's behaviour: if RAG is off for this user,
the embedding fails or times out, or the breaker is open, the caller simply gets
`status != "ok"` and keeps today's path byte for byte.

Privacy: the question text is never stored or logged here. The embedding cache
is in-process only, keyed by a SHA-256 of (normalised text, model, dims).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
import operator
import os
import random
import struct
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger("rag")


# ── Configuration ─────────────────────────────────────────────────────────────

def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _fenv(name: str, default: float) -> float:
    try:
        return float(_env(name, str(default)))
    except ValueError:
        return default


def _ienv(name: str, default: int) -> int:
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


MODEL = _env("RAG_EMBED_MODEL", "gemini-embedding-001")
DIMS = _ienv("RAG_EMBED_DIMS", 1536)
COLLECTION = _env("RAG_COLLECTION", "legal_chunks_gemini")
INDEX = _env("RAG_INDEX", "legal_chunks_gemini_vec_idx")


# Defaults chosen from the 17 Dec 2026 evaluation (dev set dev-0.2, 72 questions,
# eval_retrieval.py --sweep over floor 0.76-0.86 x boost 0-0.02 x max hits 1-5):
#   RAG_FLOOR 0.80   - finds the right section as often as 0.79 (94.6%) but says
#                      "nothing found" more often on off-topic questions (42.9% vs
#                      35.7%); at 0.81 and above correct answers start to drop
#                      (87.5% at 0.81, 82.1% at 0.82).
#   RAG_CORE_BOOST 0.02 - with the floor at 0.80, all Acts equal (0) gives 91.1%,
#                      0.02 gives 94.6%: the nudge fixes near-ties without ever
#                      lifting a weak match over the floor (the floor uses the raw score).
#   RAG_MAX_HITS 3   - 5 adds ~2 points but almost doubles the unrelated sections
#                      the answer sees (noise 3.4 vs 1.9); 3 matches today's DB limit.
# The floor cannot separate every off-topic question (their best scores reach
# 0.822, correct answers start at 0.806): that job belongs to the early gates.
def settings() -> dict:
    """Tunables, read on every call so an env change + restart is all it takes."""
    return {
        "floor": _fenv("RAG_FLOOR", 0.80),               # raw cosine below this = not confident
        "max_hits": _ienv("RAG_MAX_HITS", 3),            # sections RAG hands to the answer
        "core_boost": _fenv("RAG_CORE_BOOST", 0.02),     # 0 = every Act treated equally
        "num_candidates": _ienv("RAG_NUM_CANDIDATES", 150),
        "chunk_limit": _ienv("RAG_CHUNK_LIMIT", 40),
        "timeout_s": _fenv("RAG_TIMEOUT_S", 2.5),        # whole embed budget, retry included
        # 28 Dec 2026: re-score Atlas's candidates from the full stored vectors
        # (see _search_chunks). "off" = use Atlas's own score, as before.
        "exact_rescore": _env("RAG_EXACT_RESCORE", "on").lower() != "off",
    }


def mode() -> str:
    m = _env("RAG_ENABLED", "off").lower()
    return m if m in ("off", "qa", "on") else "off"


def env_qa_users() -> set[str]:
    """QA accounts listed in the server setting RAG_QA_USERS."""
    return {u.strip() for u in _env("RAG_QA_USERS").split(",") if u.strip()}


# 21 Dec 2026 (Callistus): QA testers can also be added and removed on the
# admin dashboard ("QA testers" tab). That list lives in the qa_testers
# collection and is loaded here at startup and after every change, so no
# restart is needed. The env list above still counts as well.
_dashboard_qa: frozenset[str] = frozenset()


def set_dashboard_qa_users(ids) -> None:
    global _dashboard_qa
    _dashboard_qa = frozenset(str(i) for i in ids if i)


def dashboard_qa_users() -> frozenset[str]:
    return _dashboard_qa


# 21 Dec 2026 (Callistus): "QA mode for the whole app" = save the RAG record
# for EVERY Ask chat, accounts and guests alike. Default from RAG_QA_ALL
# (on/off, set in docker-compose on AWS); the admin dashboard switch, once
# used, wins (stored in app_settings, loaded with the tester list).
_record_all_override: Optional[bool] = None


def set_record_all(on: Optional[bool]) -> None:
    global _record_all_override
    _record_all_override = on


def record_all() -> bool:
    if _record_all_override is not None:
        return _record_all_override
    return _env("RAG_QA_ALL", "off").lower() in ("1", "on", "true", "yes")


def _qa_users() -> set[str]:
    return env_qa_users() | set(_dashboard_qa)


def enabled_for(user_id: Optional[str]) -> bool:
    """Is vector retrieval switched on for this account?"""
    m = mode()
    if m == "on":
        return _ready
    if m == "qa":
        return _ready and bool(user_id) and str(user_id) in _qa_users()
    return False


def is_qa_user(user_id: Optional[str]) -> bool:
    """Should this account's Ask answers save the RAG record?"""
    if not user_id:
        return False
    return record_all() or str(user_id) in _qa_users()


# Readiness: set by verify_index(). Until verified, RAG stays off even if enabled.
_ready = False
_ready_reason = "not verified yet"


def status() -> dict:
    """Safe-to-expose health summary (no secrets, no question text)."""
    return {
        "mode": mode(), "ready": _ready, "reason": _ready_reason,
        "model": MODEL, "dims": DIMS, "collection": COLLECTION,
        "breaker_open": _breaker.is_open(), "cache_size": len(_cache),
        "counters": dict(_counters),
    }


# ── Core Acts (boost only, never a filter) ────────────────────────────────────

def _load_core_acts() -> frozenset[str]:
    for p in (Path(__file__).parent / "data" / "core_acts.json",
              Path(__file__).parent / "scripts" / "rag" / "core_acts.json"):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            ids = data.get("act_ids", data) if isinstance(data, dict) else data
            return frozenset(str(x) for x in ids)
        except (OSError, ValueError):
            continue
    logger.warning("[rag] core_acts.json not found — core boost has no effect")
    return frozenset()


CORE_ACTS = _load_core_acts()


# ── Counters, breaker, cache ──────────────────────────────────────────────────

_counters: dict[str, int] = {
    "calls": 0, "ok": 0, "abstain": 0, "fallback_timeout": 0,
    "fallback_error": 0, "fallback_breaker": 0, "skipped_citation": 0,
    "cache_hits": 0,
}


class _Breaker:
    """Open after N consecutive failures; stay open for `cooldown` seconds."""

    def __init__(self, threshold: int = 5, cooldown: float = 60.0):
        self.threshold, self.cooldown = threshold, cooldown
        self.failures, self.opened_at = 0, 0.0

    def is_open(self) -> bool:
        if self.failures < self.threshold:
            return False
        if time.monotonic() - self.opened_at >= self.cooldown:
            self.failures = self.threshold - 1   # half-open: one more try
            return False
        return True

    def success(self) -> None:
        self.failures = 0

    def failure(self) -> None:
        self.failures += 1
        if self.failures >= self.threshold:
            self.opened_at = time.monotonic()


_breaker = _Breaker(_ienv("RAG_BREAKER_FAILS", 5), _fenv("RAG_BREAKER_COOLDOWN_S", 60.0))

_CACHE_MAX = _ienv("RAG_CACHE_MAX", 5000)
_CACHE_TTL = _fenv("RAG_CACHE_TTL_S", 7 * 24 * 3600)
_cache: "OrderedDict[str, tuple[float, list[float]]]" = OrderedDict()


def _norm_text(text: str) -> str:
    return " ".join((text or "").lower().split())


def _cache_key(text: str) -> str:
    return hashlib.sha256(f"{MODEL}|{DIMS}|{_norm_text(text)}".encode("utf-8")).hexdigest()


def _cache_get(key: str) -> Optional[list[float]]:
    item = _cache.get(key)
    if not item:
        return None
    ts, vec = item
    if time.time() - ts > _CACHE_TTL:
        _cache.pop(key, None)
        return None
    _cache.move_to_end(key)
    return vec


def _cache_put(key: str, vec: list[float]) -> None:
    _cache[key] = (time.time(), vec)
    _cache.move_to_end(key)
    while len(_cache) > _CACHE_MAX:
        _cache.popitem(last=False)


# ── Embedding (same model as the corpus) ──────────────────────────────────────

def _l2(vec: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / n for x in vec]


def _is_retryable(exc: BaseException) -> bool:
    """Retry once only on a server error or a dropped connection.

    Never on 429 (quota — retrying makes it worse), other 4xx, or timeout.
    """
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    try:
        code = int(code) if code is not None else None
    except (TypeError, ValueError):
        code = None
    if code is not None:
        return 500 <= code < 600
    name = type(exc).__name__.lower()
    return any(k in name for k in ("connection", "reset", "remotedisconnected"))


async def _embed_raw(text: str) -> list[float]:
    """One embedding call via the backend's own Vertex AI client."""
    from google.genai import types
    from services.llm_client import _gemini_client
    client = _gemini_client()
    resp = await client.aio.models.embed_content(
        model=MODEL,
        contents=[text],
        config=types.EmbedContentConfig(task_type="RETRIEVAL_QUERY", output_dimensionality=DIMS),
    )
    values = list(resp.embeddings[0].values)
    if len(values) != DIMS:
        raise ValueError(f"embedding has {len(values)} dims, expected {DIMS}")
    return _l2(values)


# Seam for tests: replace with an async fn(text) -> list[float].
_embedder = _embed_raw


async def embed_query(text: str, timeout_s: Optional[float] = None) -> tuple[Optional[list[float]], str]:
    """Return (vector, outcome). outcome: ok | cache | timeout | error | breaker."""
    key = _cache_key(text)
    cached = _cache_get(key)
    if cached is not None:
        _counters["cache_hits"] += 1
        return cached, "cache"
    if _breaker.is_open():
        return None, "breaker"
    budget = timeout_s if timeout_s is not None else settings()["timeout_s"]
    deadline = time.monotonic() + budget

    async def _attempt() -> list[float]:
        return await asyncio.wait_for(_embedder(text), max(0.05, deadline - time.monotonic()))

    try:
        try:
            vec = await _attempt()
        except asyncio.TimeoutError:
            raise
        except Exception as exc:  # noqa: BLE001
            if not _is_retryable(exc) or deadline - time.monotonic() < 0.4:
                raise
            await asyncio.sleep(0.2 + random.random() * 0.1)
            vec = await _attempt()
    except asyncio.TimeoutError:
        _breaker.failure()
        return None, "timeout"
    except Exception as exc:  # noqa: BLE001
        _breaker.failure()
        logger.warning("[rag] embed failed: %s", type(exc).__name__)
        return None, "error"
    _breaker.success()
    _cache_put(key, vec)
    return vec, "ok"


# ── Startup: verify the index matches this model, warm up ─────────────────────

async def verify_index(db) -> bool:
    """Check the stored vectors were made with MODEL/DIMS. Sets readiness."""
    global _ready, _ready_reason
    try:
        doc = await db[COLLECTION].find_one({}, {"model": 1, "dims": 1, "provider": 1})
    except Exception as exc:  # noqa: BLE001
        _ready, _ready_reason = False, f"collection unreadable: {type(exc).__name__}"
        return False
    if not doc:
        _ready, _ready_reason = False, f"collection {COLLECTION} is empty"
    elif doc.get("model") != MODEL or int(doc.get("dims") or 0) != DIMS:
        _ready = False
        _ready_reason = (f"model mismatch: vectors are {doc.get('model')}/{doc.get('dims')}, "
                         f"queries would be {MODEL}/{DIMS}")
    else:
        from services.llm_client import gemini_mode
        if gemini_mode() != "vertex":
            _ready, _ready_reason = False, "Gemini is not in Vertex AI mode"
        else:
            _ready, _ready_reason = True, "ok"
    logger.info("[rag] mode=%s ready=%s (%s)", mode(), _ready, _ready_reason)
    return _ready


async def startup(db) -> None:
    """Fire-and-forget from the app's startup hook. Never raises."""
    try:
        if mode() == "off":
            return
        if await verify_index(db):
            await embed_query("warm up", timeout_s=10.0)   # opens the client + TLS once per worker
    except Exception as exc:  # noqa: BLE001
        logger.warning("[rag] startup check failed: %s", type(exc).__name__)


# ── Search ────────────────────────────────────────────────────────────────────

def _jurisdictions(state_code: Optional[str]) -> list[str]:
    from corpus_db import STATE_CODE_TO_JURISDICTION
    out = ["CENTRAL"]
    j = STATE_CODE_TO_JURISDICTION.get((state_code or "").upper()) if state_code else None
    if j:
        out.append(j)
    return out


def is_citation_query(question: str) -> bool:
    """A question that names an exact section goes to exact lookup, not vectors."""
    from corpus_db import _SEC_RE, _classify_statute_reference_intent, _STATUTE_REF_VALID, _STATUTE_REF_INVALID
    ref = _classify_statute_reference_intent(question or "")
    if ref in (_STATUTE_REF_VALID, _STATUTE_REF_INVALID):
        return True
    return bool(_SEC_RE.search(question or ""))


FLOAT32_DTYPE = 0x27   # BSON binary-vector dtype byte for float32 (scripts/rag/embed.py writes this)
_sumprod = getattr(math, "sumprod", None)   # Python 3.12+; plain Python below otherwise


def _vec_from_stored(v) -> Optional[list[float]]:
    """A stored embedding back to numbers: BSON binary vector (dtype 0x27, padding
    byte, little-endian float32s) or a plain array. None if it is neither."""
    if isinstance(v, (bytes, bytearray)):            # bson.Binary is a bytes subclass
        b = bytes(v)
        if len(b) >= 6 and b[0] == FLOAT32_DTYPE and (len(b) - 2) % 4 == 0:
            return list(struct.unpack(f"<{(len(b) - 2) // 4}f", b[2:]))
        return None
    if isinstance(v, list) and v:
        try:
            return [float(x) for x in v]
        except (TypeError, ValueError):
            return None
    return None


def _dot(a: list[float], b: list[float]) -> float:
    return _sumprod(a, b) if _sumprod else sum(map(operator.mul, a, b))


def _atlas_cosine_score(q: list[float], q_norm: float, v: list[float]) -> Optional[float]:
    """Atlas's score for 'cosine' similarity: (1 + cosine) / 2, in 0..1. This is
    the scale our 0.80 floor was tuned on (22 Dec, uncompressed index)."""
    if len(v) != len(q) or not q_norm:
        return None
    v_norm = math.sqrt(_dot(v, v))
    if not v_norm:
        return None
    cos = max(-1.0, min(1.0, _dot(q, v) / (q_norm * v_norm)))
    return (1.0 + cos) / 2.0


def _rescore(chunks: list[dict], vec: list[float]) -> int:
    """Replace Atlas's score with the exact one from each chunk's full vector.

    Why (28 Dec 2026): the index is compressed ("scalar quantization", 24 Dec)
    so new questions search in ~30 ms on Flex instead of ~1 s. Atlas then scores
    from the compressed numbers, a little off (up to ~0.04), which dropped
    borderline sections under the 0.80 floor (BNS 78 for stalking). Atlas still
    keeps the full vectors, so we recompute the score exactly here. A chunk whose
    vector can't be read keeps Atlas's score. Returns how many were re-scored.
    """
    q_norm = math.sqrt(_dot(vec, vec))
    n = 0
    for c in chunks:
        v = _vec_from_stored(c.pop("embedding", None))
        exact = _atlas_cosine_score(vec, q_norm, v) if v is not None else None
        if exact is not None:
            c["score_atlas"] = c.get("score")
            c["score"] = exact
            n += 1
    chunks.sort(key=lambda c: c.get("score") or 0.0, reverse=True)
    return n


async def _search_chunks(db, vec: list[float], jurisdictions: list[str], cfg: dict) -> list[dict]:
    rescore = cfg.get("exact_rescore", False)
    project = {"_id": 0, "section_id": 1, "act_id": 1, "score": {"$meta": "vectorSearchScore"}}
    if rescore:
        project["embedding"] = 1          # the full stored vector, for _rescore (~6 KB a chunk)
    pipeline = [
        {"$vectorSearch": {
            "index": INDEX,
            "path": "embedding",
            "queryVector": vec,
            "numCandidates": cfg["num_candidates"],
            "limit": cfg["chunk_limit"],
            "filter": {"jurisdiction": {"$in": jurisdictions}, "is_dead_law": {"$ne": True}},
        }},
        {"$project": project},
    ]
    chunks = await db[COLLECTION].aggregate(pipeline).to_list(cfg["chunk_limit"])
    if rescore:
        cfg["_rescored"] = _rescore(chunks, vec)
    else:
        for c in chunks:
            c.pop("embedding", None)
    return chunks


def _collapse(chunks: list[dict]) -> list[dict]:
    """Many chunks of one section → one entry with the section's best score."""
    best: dict[str, dict] = {}
    for c in chunks:
        sid = c.get("section_id")
        if not sid:
            continue
        if sid not in best or c["score"] > best[sid]["score"]:
            best[sid] = {"section_id": sid, "act_id": c.get("act_id", ""), "score": float(c["score"])}
    return sorted(best.values(), key=lambda h: h["score"], reverse=True)


def rank_sections(sections: list[dict], floor: float, core_boost: float) -> tuple[list[dict], str]:
    """Abstain check on the RAW score, then a small re-order nudge for core Acts.

    The boost only re-orders sections the search already found; it can never
    pull in a section, and never lifts a weak match over the floor.
    """
    if not sections or sections[0]["score"] < floor:
        return [], "abstain"
    for s in sections:
        s["rank_score"] = s["score"] + (core_boost if s.get("act_id") in CORE_ACTS else 0.0)
    kept = [s for s in sections if s["score"] >= floor]
    kept.sort(key=lambda s: s["rank_score"], reverse=True)
    return kept, "ok"


_PROJ = {
    "act_name": 1, "section_number": 1, "section_heading": 1, "section_text": 1,
    "source_url": 1, "verify_tier": 1, "verified_by": 1, "is_dead_law": 1,
    "dead_law_reason": 1, "serve_warning": 1, "jurisdiction": 1, "ministry": 1,
    "act_year": 1, "act_id": 1, "successor_act": 1,
}


async def retrieve_vector(db, question: str, state_code: Optional[str] = None,
                          user_id: Optional[str] = None) -> tuple[list[dict], dict]:
    """Vector hits in corpus_db's hit shape, plus a meta dict for logging/eval.

    meta["status"]:
      disabled  – RAG off for this account (caller keeps today's path)
      citation  – the question names a section: exact lookup handles it
      ok        – hits returned (top raw score ≥ floor)
      abstain   – searched, nothing confident enough
      timeout / error / breaker – fell back (caller keeps today's path)

    21 Dec 2026: meta also carries each step's time, for the QA record and
    the admin dashboard (numbers only): embed_ms (Google embedding, or the
    cache), search_ms (Atlas vector search), fetch_ms (loading the chosen
    sections + the court-rulings check). ms stays the whole RAG time.
    """
    from corpus_db import _shape, _judicial_flag
    t0 = time.monotonic()
    cfg = settings()
    meta: dict[str, Any] = {"status": "disabled", "top_score": None, "ms": 0, "hits": []}
    if not enabled_for(user_id):
        return [], meta
    _counters["calls"] += 1
    if is_citation_query(question):
        _counters["skipped_citation"] += 1
        meta["status"] = "citation"
        return [], meta

    vec, outcome = await embed_query(question, cfg["timeout_s"])
    t_embed = time.monotonic()
    meta["embed_ms"] = int((t_embed - t0) * 1000)
    if vec is None:
        meta["status"] = outcome
        _counters[f"fallback_{outcome}"] = _counters.get(f"fallback_{outcome}", 0) + 1
        meta["ms"] = int((time.monotonic() - t0) * 1000)
        return [], meta
    meta["cached"] = outcome == "cache"

    try:
        chunks = await _search_chunks(db, vec, _jurisdictions(state_code), cfg)
    except Exception as exc:  # noqa: BLE001
        logger.warning("[rag] vector search failed: %s", type(exc).__name__)
        _counters["fallback_error"] += 1
        meta.update(status="error", ms=int((time.monotonic() - t0) * 1000),
                    search_ms=int((time.monotonic() - t_embed) * 1000))
        return [], meta
    t_search = time.monotonic()
    meta["search_ms"] = int((t_search - t_embed) * 1000)

    if cfg.get("exact_rescore"):
        meta["rescored"] = cfg.pop("_rescored", 0)          # chunks scored from full vectors
    sections = _collapse(chunks)
    meta["top_score"] = round(sections[0]["score"], 4) if sections else None
    ranked, verdict = rank_sections(sections, cfg["floor"], cfg["core_boost"])
    if verdict == "abstain":
        _counters["abstain"] += 1
        meta.update(status="abstain", ms=int((time.monotonic() - t0) * 1000))
        return [], meta

    top = ranked[: cfg["max_hits"]]
    ids = [s["section_id"] for s in top]
    docs = await db.legal_sections.find({"_id": {"$in": ids}}, _PROJ).to_list(len(ids))
    by_id = {str(d["_id"]): d for d in docs}
    ordered = [(s, by_id[s["section_id"]]) for s in top if s["section_id"] in by_id]
    flags = await asyncio.gather(*[
        _judicial_flag(db, d.get("act_name", ""), d.get("section_number", "")) for _, d in ordered
    ])
    hits = []
    for (s, d), jflag in zip(ordered, flags):
        h = _shape(d, s["score"], jflag, is_anchored=False)
        h["source"] = "vector"
        h["vector_score"] = round(s["score"], 4)
        hits.append(h)
    _counters["ok"] += 1
    meta["fetch_ms"] = int((time.monotonic() - t_search) * 1000)
    meta.update(status="ok", ms=int((time.monotonic() - t0) * 1000),
                hits=[{"act_id": h["act_id"], "section": h["section_number"], "score": h["vector_score"]}
                      for h in hits])
    return hits, meta


# ── Which words RAG searches with ─────────────────────────────────────────────

def vector_query_text(message: str, retrieval_text: str, needs_translation: bool) -> str:
    """RAG searches with the user's OWN words; the text search keeps the parser rewrite.

    17 Dec 2026 evaluation: with the parser's rewrite, off-topic questions turn
    legal-sounding ("US visa" -> "visa application, immigration procedure") and
    RAG then cites something for them (14.3% correct "no law" vs 42.9% on the
    user's own words; right law ranked first 60.7% vs 64.3%; found 94.6% both).
    Exception: a question in a non-Latin script (Telugu, Devanagari, ...) uses
    the existing English translation, because the law text is in English.
    """
    if needs_translation and retrieval_text:
        return retrieval_text
    return (message or "").strip() or retrieval_text


# ── Hybrid merge (replaces the anchored-preference rule when RAG is ok) ──────

def _key(h: dict) -> str:
    return f"{h.get('act_id') or h.get('act_name', '')}|{(h.get('section_number') or '').upper()}"


def merge_db_hits(text_hits: list[dict], vector_hits: list[dict], max_hits: int) -> list[dict]:
    """Combine MongoDB text hits and vector hits into one db_hits list.

    Order and trust:
      1. Anchored text hits (exact section lookup / explicit Act label) — always kept, first.
      2. Vector hits (already above the floor), best first. A vector hit that text
         search also found is marked `corroborated` and moved ahead of the others.
      3. Unanchored text hits are kept ONLY when the vector search also found them
         (that agreement is what makes them trustworthy); alone they are dropped,
         exactly as today's rule drops them when anything better exists.
    Duplicates (same Act + section) appear once. Total capped at `max_hits`.
    The curated Python corpus is untouched and still shown first by the caller.
    """
    text_keys = {_key(h) for h in text_hits}
    out: list[dict] = []
    seen: set[str] = set()

    def add(h: dict) -> None:
        k = _key(h)
        if k not in seen:
            seen.add(k)
            out.append(h)

    for h in text_hits:
        if h.get("is_anchored"):
            add(h)
    agreed = [h for h in vector_hits if _key(h) in text_keys]
    alone = [h for h in vector_hits if _key(h) not in text_keys]
    for h in agreed:
        h["corroborated"] = True
        add(h)
    for h in alone:
        add(h)
    return out[:max(max_hits, sum(1 for h in out if h.get("is_anchored")))]
