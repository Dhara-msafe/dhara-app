"""Find the reported Supreme Court judgments that deal with a legal question.

Two steps, because the 38,000 full judgments are too large to index whole:
  1. `cases` searches the opening of every judgment, where the law reporter sums
     up what was held (judgment_heads, scripts/build_judgment_search.py). By words,
     and also by meaning when the vectors are there and DHARA's RAG model can be used.
  2. `best_passages` opens the full judgments found and picks the paragraphs that
     fit. The reporter's summary is left out here: only the court's own text may
     be quoted as the court's words.
"""
from __future__ import annotations

import asyncio
import logging
import math
import re
from collections import Counter

from advocate_studio import case_law, citations

logger = logging.getLogger("advocate_studio.search")

HEADS, VECTORS, VECTOR_INDEX = "judgment_heads", "judgment_vectors", "judgment_vectors_idx"
INFO, COMMON = "judgment_search_info", "common_words"
CITED = 0.3  # what a case earns when a judgment that was found names it, beside 1 for being found
_WORD = re.compile(r"[a-z][a-z'’]+|\d+[a-z]?(?:-[a-z])?\b", re.I)
_STOP = set("""a an the of and or to in on for by with from at as is are was were be been being it its this that these those which who whom whose
what when where why how can could may might must shall should will would do does did has have had not no if then than there their they he she his her
him we our you your i my me any all some such under between into over about against also only other so but s ss section sections act court case
held law legal whether person persons one two per up out after before during while""".split())


def terms(text: str) -> list[str]:
    out = []
    for word in _WORD.findall(text.lower().replace("’", "'")):
        word = word.removesuffix("'s")
        if word not in _STOP and (len(word) > 2 or word[0].isdigit()):
            out.append(_stem(word))
    return out


def bare_words(text: str) -> list[str]:
    return [w.lower() for w in _WORD.findall(text) if w.lower() not in _STOP]


def _stem(word: str) -> str:
    """Enough to bring "arrested", "arrests" and "arrest" together."""
    for end, put in (("ies", "y"), ("sses", "ss"), ("ation", "at"), ("ing", ""), ("ed", ""), ("es", "e"), ("s", ""), ("e", "")):
        if word.endswith(end) and len(word) - len(end) >= 4 and not (end == "s" and word.endswith("ss")):
            return (word[:-len(end)] + put).removesuffix("e")
    return word


def bm25(query: list[str], texts: list[list[str]], k1: float = 1.4, b: float = 0.6) -> list[float]:
    """How well each text fits the query, judged within these texts."""
    if not texts:
        return []
    counts = [Counter(t) for t in texts]
    mean = sum(map(len, texts)) / len(texts) or 1
    scores = [0.0] * len(texts)
    for term in set(query):
        having = sum(term in c for c in counts)
        if not having:
            continue
        weight = math.log(1 + (len(texts) - having + 0.5) / (having + 0.5))
        for i, c in enumerate(counts):
            if tf := c[term]:
                scores[i] += weight * tf * (k1 + 1) / (tf + k1 * (1 - b + b * len(texts[i]) / mean))
    return scores


# ── 1. Which judgments ───────────────────────────────────────────────────────

async def ready(db) -> bool:
    return bool(await db[HEADS].find_one({}, {"_id": 1}))


async def by_meaning_ready(db) -> bool:
    """The vectors are there, made by the model that would read the question."""
    import rag_retrieval as rag
    from services.llm_client import gemini_mode

    if gemini_mode() != "vertex":
        return False
    row = await db[VECTORS].find_one({}, {"model": 1, "dims": 1})
    return bool(row) and (row["model"], row["dims"]) == (rag.MODEL, rag.DIMS)


async def _by_words(db, query: str, limit: int) -> list[str]:
    words = list(dict.fromkeys(bare_words(query)))
    if not words:
        return []
    common = set((await db[INFO].find_one({"_id": COMMON}) or {}).get("words", []))
    rare = [w for w in words if w not in common]
    words = " ".join(rare if len(rare) >= 3 else words)
    rows = await db[HEADS].find({"$text": {"$search": words}}, {"text": 1, "score": {"$meta": "textScore"}}
                                ).sort([("score", {"$meta": "textScore"})]).limit(limit * 4).to_list(limit * 4)
    scores = bm25(terms(query), [terms(r["text"]) for r in rows])
    return [r["_id"] for _, r in sorted(zip(scores, rows), key=lambda x: -x[0])][:limit]


async def _by_meaning(db, query: str, limit: int) -> list[str]:
    import rag_retrieval as rag

    vector, outcome = await rag.embed_query(query, timeout_s=8)
    if not vector:
        raise RuntimeError(outcome)
    rows = await db[VECTORS].aggregate([
        {"$vectorSearch": {"index": VECTOR_INDEX, "path": "embedding", "queryVector": vector, "numCandidates": limit * 15, "limit": limit * 3}},
        {"$project": {"case_id": 1}}]).to_list(limit * 3)
    return list(dict.fromkeys(r["case_id"] for r in rows))[:limit]


async def cases(db, queries: list[str], limit: int = 8) -> tuple[list[dict], list[str]]:
    """(rows of case_index with `summary`, how it was searched). Best first."""
    meaning = await by_meaning_ready(db)

    async def one(search, query: str) -> list[str] | None:
        try:
            return await search(db, query, 60)
        except Exception as exc:
            logger.warning("[studio] judgment search failed (%s): %s", search.__name__, type(exc).__name__)
            return None
    lists = await asyncio.gather(*[one(s, q) for q in queries for s in ([_by_words, _by_meaning] if meaning else [_by_words])])
    if all(x is None for x in lists):
        raise case_law.NotReady("The search did not work. This is not an empty result. Try again.")
    step = 2 if meaning else 1
    how = ["words"] + (["meaning"] if meaning and any(x is not None for x in lists[1::step]) else [])
    points: Counter = Counter()
    named: dict[str, list[str]] = {}
    for n, found in enumerate(lists):
        for rank, case_id in enumerate(found or []):
            # The first query is the question as it was asked, so it counts a little more.
            points[case_id] += (1.3 if n < step else 1.0) / (20 + rank)
    # A leading case is named by the judgments that follow it, so let them point to it.
    async for r in db[HEADS].find({"_id": {"$in": list(points)}}, {"cites": 1}):
        named[r["_id"]] = r.get("cites", [])
    for case_id, worth in list(points.items()):
        for other in named.get(case_id, []):
            points[other] += CITED * worth
    best = [case_id for case_id, _ in points.most_common(limit)]
    rows = {r["_id"]: r for r in await db.case_index.find({"_id": {"$in": best}}).to_list(limit)}
    heads = {r["_id"]: r["text"] for r in await db[HEADS].find({"_id": {"$in": best}}).to_list(limit)}
    return [{**rows[i], "summary": heads.get(i, "")} for i in best if i in rows], how


# ── 2. Which paragraphs ──────────────────────────────────────────────────────

_STARTS = [re.compile(p, re.I) for p in (
    r"(?:judgments?|orders?)\s*/\s*orders? of the supreme court", r"(?:judgment|order)s? of the court (?:was|were) delivered|following (?:judgment|order)",
    r"appearances for parties", r"\b(?:appellate|original|advisory|inherent|review)\s+j[ui1l]ris\w+")]
_HEADER = re.compile(r"SUPREME COURT REPORTS|^\W*[A-H]?\W*\d{0,4}\W*[A-H]?\W*$|\[\d{4}\].{0,14}S\.?\s?C\.?\s?R", re.I)


def court_text(pages: list[str]) -> list[str]:
    """The pages with the reporter's summary blanked, so that page numbers stay right."""
    pages = [citations.CUT.sub("", p) for p in pages]
    for pattern in _STARTS:
        for n, page in enumerate(pages[:40]):
            if m := pattern.search(page):
                return [""] * n + [page[m.end():]] + pages[n + 1:]
    return pages


def passages(pages: list[str], size: int = 200) -> list[dict]:
    """[{page, text}] in reading order, cut at numbered paragraphs where possible."""
    out: list[dict] = []
    words: list[str] = []
    first = 1
    for n, page in enumerate(pages, 1):
        for line in citations.clean_page(page).splitlines():
            if _HEADER.search(line.strip()):
                continue
            if words and (len(words) >= size or len(words) >= 60 and re.match(r"\s*\d{1,3}(?:\.\d+)?\.\s", line)):
                out.append({"page": first, "text": " ".join(words)})
                words = []
            if not words:
                first = n
            words += line.split()
    if len(words) >= 15:
        out.append({"page": first, "text": " ".join(words)})
    return out


def best_passages(queries: list[str], judgments: dict[str, list[str]], per_case: int = 3) -> dict[str, list[dict]]:
    """The paragraphs of each judgment that fit the question, in reading order."""
    pool = [(case_id, p) for case_id, pages in judgments.items() for p in passages(court_text(pages))]
    scores = bm25([t for q in queries for t in terms(q)], [terms(p["text"]) for _, p in pool])
    out: dict[str, list[dict]] = {case_id: [] for case_id in judgments}
    for score, i in sorted(((s, i) for i, s in enumerate(scores)), key=lambda x: (-x[0], x[1])):
        case_id, p = pool[i]
        if score > 0 and len(out[case_id]) < per_case:
            out[case_id].append({**p, "at": i})
    return {k: sorted(v, key=lambda p: p["at"]) for k, v in out.items() if v}


async def open_judgments(db, case_ids: list[str], seconds: float) -> dict[str, list[str]]:
    """The full text of these judgments, or of those that arrive in time. The rest
    keep loading, so that they are there at the next question."""
    tasks = {case_id: asyncio.create_task(case_law.judgment_pages(db, case_id)) for case_id in case_ids}
    for t in tasks.values():
        _loading.add(t)
        t.add_done_callback(_finished)
    if tasks:
        await asyncio.wait(tasks.values(), timeout=seconds)
    return {i: t.result() for i, t in tasks.items() if t.done() and not t.cancelled() and not t.exception()}


_loading: set[asyncio.Task] = set()


def _finished(task: asyncio.Task) -> None:
    _loading.discard(task)
    if not task.cancelled():
        task.exception()  # already logged where it happened
