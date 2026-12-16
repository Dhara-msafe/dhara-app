#!/usr/bin/env python3
"""
check_setup.py - verify Atlas and the embedding provider before spending anything.

    python backend/scripts/rag/check_setup.py --provider gemini
    python backend/scripts/rag/check_setup.py --provider openai

Prints no secrets: database names, counts, the project id, region and the
service account's email only.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from pymongo import MongoClient

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import providers as P  # noqa: E402


def check_atlas() -> bool:
    url = os.environ.get("MONGO_URL")
    db_name = os.environ.get("CORPUS_DB_NAME")
    if not (url and db_name):
        print("FAIL  MONGO_URL or CORPUS_DB_NAME missing from backend/.env")
        return False
    try:
        c = MongoClient(url, serverSelectionTimeoutMS=10000)
        c.admin.command("ping")
        db = c[db_name]
        cols = set(db.list_collection_names())
        print(f"PASS  Atlas reachable  ({db_name})")
        for name in ("legal_sections", "legal_chunks", "legal_chunks_gemini"):
            n = db[name].estimated_document_count() if name in cols else 0
            print(f"      {name:22} {n:>8,}")
        return True
    except Exception as e:
        print(f"FAIL  Atlas: {type(e).__name__}: {str(e)[:200]}")
        return False


def check_provider(provider: str) -> bool:
    if provider == "gemini":
        project, location = P.vertex_settings()
        print(f"      project  : {project or '(missing)'}")
        print(f"      region   : {location}")
        for name in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
            if os.environ.get(name):
                print(f"NOTE  {name} is in backend/.env - ignored here. Never put it in the "
                      "backend's environment: it switches the chat off Vertex.")
    try:
        vec = P.embed_query(provider, "he hits me")
        if provider == "gemini":
            print(f"      identity : {P.credential_source}")
        want = P.spec(provider)["dims"]
        if len(vec) != want:
            print(f"FAIL  {provider}: got {len(vec)} dims, expected {want}")
            return False
        print(f"PASS  {provider} embeddings OK - {len(vec)} dims")
        return True
    except SystemExit as e:
        print(str(e))
        return False
    except Exception as e:
        msg = str(e)
        print(f"FAIL  {provider}: {type(e).__name__}: {msg[:300]}")
        if "PERMISSION_DENIED" in msg or "403" in msg:
            print("      -> the service account needs the 'Vertex AI User' role on this project")
        elif "SERVICE_DISABLED" in msg or "has not been used" in msg:
            print("      -> Vertex AI API is not enabled on this project, or the project id is wrong")
        elif "credentials" in msg.lower():
            print("      -> check GOOGLE_APPLICATION_CREDENTIALS points at the key file")
        return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--provider", choices=sorted(P.PROVIDERS), default="gemini")
    args = ap.parse_args()
    ok = check_atlas()
    ok = check_provider(args.provider) and ok
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
