#!/usr/bin/env python3
"""
query_test.py - ask the vector index a question and see what comes back.

Runs the FULL guard pipeline, not a bare similarity search:
  $vectorSearch   filter is_dead_law != true           <- G1, inside the index
  $lookup         legal_sections                       <- rehydrate the real text
  $lookup         judicial_invalidations               <- G2, struck-down warning
  $addFields      badge from verify_tier + verified_by <- G3

    python backend/scripts/rag/query_test.py --suite --core --provider both
    python backend/scripts/rag/query_test.py "he hits me" --provider gemini -k 5
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

from pymongo import MongoClient

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import providers as P  # noqa: E402

CORE_ACTS = HERE / "core_acts.json"

SUITE = [
    "he hits me",
    "my husband's family is asking for money",
    "can the police arrest a woman at night",
    "police refused to file my FIR",
    "someone is sharing my photos online without consent",
    "my boss keeps making comments about my body",
]


def core_act_ids() -> list[str]:
    """Acts the chat path searches by default. The full corpus stays in the
    index for explicit 'what does Act X say' lookups."""
    if not CORE_ACTS.exists():
        sys.exit(f"FAIL  {CORE_ACTS} not found")
    return json.loads(CORE_ACTS.read_text(encoding="utf-8"))["act_ids"]


def pipeline(index: str, qvec: list[float], k: int, state: str | None, acts: list[str] | None):
    clauses: list[dict] = [{"is_dead_law": {"$ne": True}}]
    if state:
        clauses.append({"jurisdiction": state})
    if acts:
        clauses.append({"act_id": {"$in": acts}})
    flt = clauses[0] if len(clauses) == 1 else {"$and": clauses}
    return [
        {"$vectorSearch": {
            "index": index, "path": "embedding", "queryVector": qvec,
            "numCandidates": max(150, k * 30), "limit": k, "filter": flt,
        }},
        {"$addFields": {"score": {"$meta": "vectorSearchScore"}}},
        {"$lookup": {"from": "legal_sections", "localField": "section_id",
                     "foreignField": "_id", "as": "sec"}},
        {"$unwind": "$sec"},
        {"$lookup": {
            "from": "judicial_invalidations",
            "let": {"a": "$sec.act_name", "s": "$sec.section_number"},
            "pipeline": [{"$match": {"$expr": {"$and": [
                {"$eq": ["$act_name", "$$a"]}, {"$eq": ["$section_number", "$$s"]},
            ]}}}],
            "as": "ji",
        }},
        {"$project": {
            "score": 1, "part_index": 1, "part_total": 1,
            "act_name": "$sec.act_name",
            "section_number": "$sec.section_number",
            "section_heading": "$sec.section_heading",
            "badge": {"$cond": [
                {"$and": [{"$eq": ["$sec.verify_tier", 1]}, {"$ne": ["$sec.verified_by", None]}]},
                "Advocate Reviewed", "$$REMOVE"]},
            "judicial_warning": {"$arrayElemAt": ["$ji.user_warning", 0]},
        }},
    ]


def run(db, provider: str, q: str, k: int, state, acts) -> int:
    s = P.spec(provider)
    t0 = time.time()
    qvec = P.embed_query(provider, q)
    t_embed = (time.time() - t0) * 1000
    t0 = time.time()
    try:
        rows = list(db[s["collection"]].aggregate(pipeline(s["index"], qvec, k, state, acts)))
    except Exception as e:
        print(f"\n  [{provider}] FAIL  {type(e).__name__}: {str(e)[:300]}")
        print(f"      index may still be building: "
              f"python backend/scripts/rag/create_index.py --provider {provider} --status")
        return 1
    t_search = (time.time() - t0) * 1000
    scope = f"core {len(acts)} Acts" if acts else "full corpus"
    print(f"\n  [{provider}]  embed {t_embed:.0f}ms · search {t_search:.0f}ms · {scope}")
    if not rows:
        print("    (nothing returned)")
        return 0
    for i, r in enumerate(rows, 1):
        part = "" if r.get("part_total", 1) == 1 else f" [part {r['part_index'] + 1}/{r['part_total']}]"
        print(f"    {i}. {r['score']:.4f}  {r.get('act_name', '?')} s.{r.get('section_number', '?')}{part}")
        print(f"         {r.get('section_heading') or '(no heading)'}")
        if r.get("badge"):
            print(f"         [{r['badge']}]")
        if r.get("judicial_warning"):
            print(f"         !! {r['judicial_warning'][:120]}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("question", nargs="*")
    ap.add_argument("-k", type=int, default=5)
    ap.add_argument("--provider", choices=sorted(P.PROVIDERS) + ["both"], default="openai")
    ap.add_argument("--state", default=None, help="jurisdiction filter, e.g. CENTRAL")
    ap.add_argument("--suite", action="store_true", help="run the built-in question set")
    ap.add_argument("--core", action="store_true", help="restrict to core_acts.json")
    args = ap.parse_args()

    questions = SUITE if args.suite else [" ".join(args.question)]
    if not questions or not questions[0]:
        sys.exit("give a question, or use --suite")
    providers = sorted(P.PROVIDERS) if args.provider == "both" else [args.provider]

    mongo_url = os.environ.get("MONGO_URL")
    db_name   = os.environ.get("CORPUS_DB_NAME")
    if not (mongo_url and db_name):
        sys.exit("FAIL  MONGO_URL or CORPUS_DB_NAME missing from backend/.env")
    db = MongoClient(mongo_url, serverSelectionTimeoutMS=15000)[db_name]
    acts = core_act_ids() if args.core else None

    failures = 0
    for q in questions:
        print(f"\n=== {q!r} ===")
        for p in providers:
            failures += run(db, p, q, args.k, args.state, acts)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
