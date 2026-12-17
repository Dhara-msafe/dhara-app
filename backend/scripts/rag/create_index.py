#!/usr/bin/env python3
"""
create_index.py - create (or inspect) the Atlas Vector Search index for a provider.

    python backend/scripts/rag/create_index.py --provider gemini            # create
    python backend/scripts/rag/create_index.py --provider gemini --status   # ready yet?
    python backend/scripts/rag/create_index.py --provider gemini --print    # just the JSON

The backend pins pymongo 4.6.3, which cannot create a vector index, and creating
one from a driver also needs the atlasAdmin role. When either blocks, this
prints the exact JSON to paste into the Atlas UI instead - an equally valid route.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from pymongo import MongoClient

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import providers as P  # noqa: E402


def definition(s: dict) -> dict:
    return {"fields": [
        {"type": "vector", "path": "embedding",
         "numDimensions": s["dims"], "similarity": "cosine"},
        {"type": "filter", "path": "is_dead_law"},
        {"type": "filter", "path": "jurisdiction"},
        {"type": "filter", "path": "act_id"},
    ]}


def ui_instructions(s: dict) -> None:
    print("\n  Create it in the Atlas UI:")
    print("    1. Atlas -> your cluster -> Search (or 'Atlas Search') tab")
    print("    2. Create Search Index -> choose 'Atlas Vector Search' -> JSON Editor")
    print(f"    3. Database:   {os.environ.get('CORPUS_DB_NAME')}")
    print(f"       Collection: {s['collection']}")
    print(f"    4. Index Name: {s['index']}")
    print("    5. Replace the editor contents with:\n")
    print(json.dumps(definition(s), indent=2))
    print("\n    6. Next -> Create. Then poll with --status until queryable=True.")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--provider", choices=sorted(P.PROVIDERS), default="openai")
    ap.add_argument("--status", action="store_true", help="report index status only")
    ap.add_argument("--print", dest="show", action="store_true", help="print the JSON and exit")
    args = ap.parse_args()
    s = P.spec(args.provider)

    if args.show:
        ui_instructions(s)
        return 0

    mongo_url = os.environ.get("MONGO_URL")
    db_name   = os.environ.get("CORPUS_DB_NAME")
    if not (mongo_url and db_name):
        sys.exit("FAIL  MONGO_URL or CORPUS_DB_NAME missing from backend/.env")

    col = MongoClient(mongo_url, serverSelectionTimeoutMS=15000)[db_name][s["collection"]]
    n = col.count_documents({})
    print(f"  {db_name}.{s['collection']}: {n:,} documents")
    if n == 0:
        print("  WARN  collection is empty - run embed.py first")

    try:
        existing = list(col.list_search_indexes())
    except Exception as e:
        print(f"  (this driver cannot list search indexes: {type(e).__name__})")
        existing = []
    for ix in existing:
        print(f"  found index '{ix.get('name')}' status={ix.get('status')} "
              f"queryable={ix.get('queryable')}")

    if args.status:
        if not existing:
            print("  no search indexes reported")
        return 0

    if any(ix.get("name") == s["index"] for ix in existing):
        print(f"\n  '{s['index']}' already exists - nothing to do.")
        return 0

    try:
        from pymongo.operations import SearchIndexModel
        col.create_search_index(SearchIndexModel(definition=definition(s),
                                                 name=s["index"], type="vectorSearch"))
        print(f"\n  created '{s['index']}' - poll with --status until queryable=True.")
    except Exception as e:
        print(f"\n  could not create it from here: {type(e).__name__}: {str(e)[:160]}")
        ui_instructions(s)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
