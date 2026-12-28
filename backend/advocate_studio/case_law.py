"""Is a cited case real? Looks it up in the list of reported Supreme Court judgments.

The list is corpus_seed/supreme_court_cases.jsonl.gz (scripts/build_case_index.py),
loaded into the library database the first time it is needed. Only two things go
to the outside: the address of a public judgment file, when a quotation is compared.
Never the matter, the client or the quoted words.
"""
from __future__ import annotations

import asyncio
import gzip
import io
import json
import logging
import re
import threading
from pathlib import Path

import httpx
from pymongo import ReplaceOne
from starlette.concurrency import run_in_threadpool

from advocate_studio import citations as c

logger = logging.getLogger("advocate_studio.case_law")

SEED = Path(__file__).parents[1] / "corpus_seed" / "supreme_court_cases.jsonl.gz"
CREDIT = ("Case list and judgment files: Indian Supreme Court Judgments, Registry of Open Data on AWS, "
          "from the Supreme Court's reports site scr.sci.gov.in. Licence CC BY 4.0. Party names and numbers were put in one format.")
FILES = "https://indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com/data/pdf/year={}/english/{}_EN.pdf"
_MAX_PDF = 90 * 1024 * 1024
_SAME = 0.62      # how well a name must fit to be the same case
_loading = asyncio.Lock()
_one_file = asyncio.Semaphore(1)  # a long judgment needs much memory
_pdfium = threading.Lock()


class NotReady(Exception):
    """The case list, or a judgment file, cannot be used just now."""


def _head() -> dict:
    with gzip.open(SEED, "rt", encoding="utf-8") as f:
        return json.loads(f.readline())


def _row(case: dict) -> dict:
    return {**case, "scr_key": c.scr_key(case["scr"]), "neutral_key": c.neutral_key(case["neutral"]),
            "words": list(dict.fromkeys(c.words(case["petitioner"]) + c.words(case["respondent"])))}


async def ready(db) -> dict:
    """Load the list if this version is not loaded. Gives {version, count, last_decided}."""
    try:
        head = await run_in_threadpool(_head)
        async with _loading:
            have = await db.case_index_meta.find_one({"_id": "supreme_court"})
            if have and have["version"] == head["version"]:
                return head
            for field in ("scr_key", "neutral_key", "words"):
                await db.case_index.create_index(field)

            def rows() -> list[dict]:
                with gzip.open(SEED, "rt", encoding="utf-8") as f:
                    next(f)
                    return [_row(json.loads(line)) for line in f]
            cases = await run_in_threadpool(rows)
            for i in range(0, len(cases), 2000):
                await db.case_index.bulk_write([ReplaceOne({"_id": x["_id"]}, x, upsert=True) for x in cases[i:i + 2000]], ordered=False)
            # Written last: a load that stopped half way is done again.
            await db.case_index_meta.replace_one({"_id": "supreme_court"}, {"_id": "supreme_court", **head}, upsert=True)
            logger.info("[studio] case list loaded: %d", len(cases))
        return head
    except Exception as exc:
        logger.exception("[studio] case list not ready")
        raise NotReady("The list of judgments could not be opened. Nothing was checked. Try again.") from exc


def _shown(row: dict) -> dict:
    return {"id": row["_id"], "name": " v. ".join(x for x in (row["petitioner"], row["respondent"]) if x)[:400], "scr": row["scr"], "neutral": row["neutral"],
            "date": row["date"], "judges": row["judges"][:300], "url": FILES.format(row["years"][-1], row["_id"])}


async def by_name(db, name: str) -> tuple[list[tuple[float, dict]], list[dict]]:
    """Real cases whose parties fit the name, best first, and those where only one party does."""
    sides = [c.words(x) for x in c.split_name(name)]
    if not all(sides):
        return [], []
    telling = [[w for w in side if w not in c.COMMON] for side in sides]
    rows: dict[str, dict] = {}
    for w in [w for side in telling for w in sorted(side, key=len, reverse=True)[:3]]:
        for row in await db.case_index.find({"words": w}).to_list(600):
            rows[row["_id"]] = row
    if not rows:  # only everyday words, or a different spelling
        query = [{"words": {"$all": sides[0] + sides[1]}}] if not any(telling) else [
            {"words": {"$regex": f"^{re.escape(max(side, key=len)[:4])}"}} for side in telling if side and len(max(side, key=len)) >= 5]
        for q in query:
            for row in await db.case_index.find(q).to_list(1500):
                rows[row["_id"]] = row
    scored = await run_in_threadpool(lambda: [(c.same_case(name, r["petitioner"], r["respondent"]), r) for r in rows.values()])
    found = sorted((x for x in scored if x[0] >= _SAME), key=lambda x: -x[0])
    return found, [] if found else [r for _, r in scored if c.one_party(name, r["petitioner"], r["respondent"])]


def _best(found: list[tuple[float, dict]], year: int | None) -> tuple[list[dict], bool]:
    """The cases that fit best, and whether the year fits them too.
    A report comes out in the year of the judgment or in the two years after."""
    if not found:
        return [], True
    def fits(row: dict) -> bool:
        return year is None or not row["date"] or -1 <= year - int(row["date"][:4]) <= 2
    in_year = [x for x in found if fits(x[1])]
    pool = in_year or found
    top = pool[0][0]
    return [row for score, row in pool if score >= top - 0.08][:6], bool(in_year)


async def look_up(db, citation: dict) -> dict:
    """{status, case, candidates}.

    match          the official number and the names belong to the same reported case
    number_only    the number is real; no name was given, so the advocate must compare it
    names_differ   the number is real and one party is the same, but the other is not
    wrong_case     the number is real but belongs to another case
    wrong_number   the case is real but has another number
    name_only      a reported case has these names and year. The number is from a private
                   report (SCC, AIR and others), which DHARA cannot check
    wrong_year     a case has these names, but in another year
    several        more than one case fits: choose
    not_found      not in the list
    other_court    another court's judgment, which the list does not hold
    no_name        no pair of names, and no official number
    """
    name, refs = citation["name"], citation["refs"]
    official = [r for r in refs if r["kind"] in ("neutral", "scr")]
    keys = [r["key"] for r in official]
    number = [{"scr_key": {"$regex": c.key_pattern(k)}} if "?" in k else {"scr_key": k} if k.startswith("scr") else {"neutral_key": k} for k in keys]
    rows = await db.case_index.find({"$or": number}).to_list(40) if keys else []
    found, half = await by_name(db, name) if name else ([], [])

    def answer(status: str, case: dict | None = None, others: list[dict] = ()) -> dict:
        return {"status": status, "case": _shown(case) if case else None, "candidates": [_shown(x) for x in others]}

    if rows and not name:
        return answer("number_only", rows[0]) if len(rows) == 1 else answer("several", None, rows[:6])
    fit = sorted(((c.same_case(name, r["petitioner"], r["respondent"]), r) for r in rows), key=lambda x: -x[0]) if rows else []
    if fit and fit[0][0] >= _SAME:
        case = fit[0][1]
        # Two official numbers must both belong to it.
        if not all(c.key_fits(k, case["scr_key"]) or k == case["neutral_key"] for k in keys):
            return answer("wrong_number", case)
        return answer("match", case)
    year = refs[0]["year"] if refs else None
    best, year_fits = _best(found, year)
    near = [r for r in half if year and r["date"] and -1 <= year - int(r["date"][:4]) <= 2][:3]
    if fit and c.one_party(name, fit[0][1]["petitioner"], fit[0][1]["respondent"]):
        return answer("names_differ", fit[0][1], best[:3] if year_fits else [])
    if fit:
        return answer("wrong_case", fit[0][1], best[:3] if year_fits else [])
    if official:
        return answer("wrong_number", best[0]) if len(best) == 1 else answer("several", None, best) if best else answer("not_found", None, near)
    elsewhere = bool(refs) and all(r["court"] for r in refs)
    if elsewhere and not (best and year_fits and all(r["court"] == "?" for r in refs)):
        return answer("other_court")
    if " v. " not in name:
        return answer("no_name")
    if not best:
        return answer("not_found", None, near)
    if not year_fits:
        return answer("wrong_year", best[0], best[1:4])
    return answer("name_only", best[0]) if len(best) == 1 else answer("several", None, best)


async def get(db, case_id: str) -> dict | None:
    row = await db.case_index.find_one({"_id": case_id})
    return _shown(row) if row else None


# ── The judgment itself ──────────────────────────────────────────────────────

def _pdf_text(data: bytes) -> list[str]:
    import pypdfium2 as pdfium

    with _pdfium:
        pdf = pdfium.PdfDocument(data)
        try:
            out = []
            for i in range(min(len(pdf), 1500)):
                page = pdf[i]
                text = page.get_textpage()
                out.append(text.get_text_bounded())
                text.close()
                page.close()
            return out
        finally:
            pdf.close()


async def judgment_pages(db, case_id: str) -> list[str]:
    """The text of the official report of a case, page by page. Kept, so it is fetched once."""
    kept = await db.case_text.find_one({"_id": case_id})
    if kept:
        return kept["pages"]
    row = await db.case_index.find_one({"_id": case_id})
    if not row:
        raise NotReady("This case is not in the list.")
    async with _one_file:
        try:
            data = await _download(row)
            pages = await run_in_threadpool(_pdf_text, data)
        except Exception as exc:
            logger.warning("[studio] judgment not read: %s", type(exc).__name__)
            raise NotReady("The judgment could not be opened just now. Try again, or compare the words yourself.") from exc
    if sum(len(p) for p in pages) < 200:
        raise NotReady("The official copy of this judgment has no text that DHARA can read. Compare the words yourself.")
    if sum(len(p.encode()) for p in pages) < 12_000_000:  # Mongo's limit for one record is 16 MB
        await db.case_text.replace_one({"_id": case_id}, {"_id": case_id, "pages": pages}, upsert=True)
    return pages


async def _download(row: dict) -> bytes:
    async with httpx.AsyncClient(timeout=httpx.Timeout(20, read=40)) as client:
        for year in reversed(row["years"]):
            out = io.BytesIO()
            async with client.stream("GET", FILES.format(year, row["_id"])) as r:
                if r.status_code == 404 or r.status_code == 403:
                    continue
                r.raise_for_status()
                async for chunk in r.aiter_bytes():
                    out.write(chunk)
                    if out.tell() > _MAX_PDF:
                        raise ValueError("too large")
            return out.getvalue()
    raise FileNotFoundError(row["_id"])
