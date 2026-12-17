#!/usr/bin/env python3
"""
embed.py - embed chunks.jsonl and upsert them into MongoDB Atlas.

    python backend/scripts/rag/embed.py --provider gemini --core --dry-run
    python backend/scripts/rag/embed.py --provider gemini --core --resume
    python backend/scripts/rag/embed.py --provider gemini --resume          # everything
    python backend/scripts/rag/embed.py --provider openai --resume          # the original

Reads   backend/scripts/rag/chunks.jsonl     (produced by chunk.py)
Writes  ONE collection, fixed per provider in providers.py:
            openai -> legal_chunks
            gemini -> legal_chunks_gemini

SAFETY
  - No collection name comes from arguments or the environment. No delete, no
    drop, no index change anywhere in this script.
  - Chunk _id is deterministic, so re-running updates in place and never
    duplicates. Interrupt it freely; --resume skips what is already stored.
  - --dry-run makes no API call and no write.
"""
from __future__ import annotations

import argparse
import json
import os
import struct
import sys
import time
from pathlib import Path

from bson.binary import Binary
from pymongo import MongoClient, UpdateOne
from tqdm import tqdm

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import providers as P  # noqa: E402

EMBED_BATCH   = 128
WRITE_BATCH   = 500
FLOAT32_DTYPE = 0x27            # BSON binary vector dtype for float32

CHUNKS    = HERE / "chunks.jsonl"
CORE_ACTS = HERE / "core_acts.json"


def to_bindata(vector: list[float]) -> Binary:
    """BSON binary subtype 9 (Atlas vector format): 4 bytes per dimension
    instead of ~12.8 for a BSON array. Byte-identical to Binary.from_vector()."""
    try:
        from bson.binary import BinaryVectorDtype
        return Binary.from_vector(vector, BinaryVectorDtype.FLOAT32)
    except Exception:
        payload = bytes([FLOAT32_DTYPE, 0x00]) + struct.pack(f"<{len(vector)}f", *vector)
        return Binary(payload, 9)


def load_chunks(path: Path) -> list[dict]:
    if not path.exists():
        sys.exit(f"FAIL  {path} not found - run chunk.py first")
    with path.open(encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def main() -> int:
    ap = argparse.ArgumentParser(description="Embed chunks into Atlas.")
    ap.add_argument("--provider", choices=sorted(P.PROVIDERS), default="openai")
    ap.add_argument("--core", action="store_true", help="only chunks from the Acts in core_acts.json")
    ap.add_argument("--dry-run", action="store_true", help="no API call, no write")
    ap.add_argument("--resume", action="store_true", help="skip chunks already stored")
    ap.add_argument("--limit", type=int, default=0, help="stop after N chunks")
    ap.add_argument("--chunks", type=Path, default=CHUNKS)
    args = ap.parse_args()

    s          = P.spec(args.provider)
    collection = s["collection"]
    mongo_url  = os.environ.get("MONGO_URL")
    db_name    = os.environ.get("CORPUS_DB_NAME")
    if not (mongo_url and db_name):
        sys.exit("FAIL  MONGO_URL or CORPUS_DB_NAME missing from backend/.env")

    chunks = load_chunks(args.chunks)
    if args.core:
        core = set(json.loads(CORE_ACTS.read_text(encoding="utf-8"))["act_ids"])
        chunks = [c for c in chunks if c.get("act_id") in core]
    if args.limit:
        chunks = chunks[:args.limit]

    tokens = sum(len(c["text"]) for c in chunks) / 4.0
    print(f"  provider      : {P.describe(args.provider)}")
    print(f"  chunks        : {len(chunks):,}{'  (core Acts only)' if args.core else ''}")
    print(f"  database      : {db_name}")
    print(f"  collection    : {collection}")
    print(f"  est. tokens   : {tokens:,.0f}")
    print(f"  est. cost     : ${tokens / 1_000_000 * s['usd_per_million']:,.2f}  (+/- 20%)")

    if args.dry_run:
        print("\n  DRY RUN - nothing called, nothing written.")
        return 0
    if not chunks:
        print("\n  Nothing to embed.")
        return 0

    client = MongoClient(mongo_url, serverSelectionTimeoutMS=15000)
    col = client[db_name][collection]
    client.admin.command("ping")

    if args.resume:
        have = {d["_id"] for d in col.find({}, {"_id": 1})}
        before = len(chunks)
        chunks = [c for c in chunks if c["_id"] not in have]
        print(f"  resume        : {before - len(chunks):,} already stored, {len(chunks):,} to do")
        if not chunks:
            print("\n  Nothing to do.")
            return 0

    started = time.time()
    pending: list[UpdateOne] = []
    written = 0

    def flush() -> None:
        nonlocal pending, written
        if pending:
            res = col.bulk_write(pending, ordered=False)
            written += res.upserted_count + res.modified_count + res.matched_count
            pending = []

    bar = tqdm(total=len(chunks), unit="chunk", desc=f"embedding ({args.provider})")
    for start in range(0, len(chunks), EMBED_BATCH):
        batch = chunks[start:start + EMBED_BATCH]
        vectors = P.embed_documents(args.provider, [c["text"] for c in batch])
        if len(vectors) != len(batch):
            sys.exit(f"FAIL  asked for {len(batch)} vectors, got {len(vectors)}")
        for chunk, vector in zip(batch, vectors):
            if len(vector) != s["dims"]:
                sys.exit(f"FAIL  vector has {len(vector)} dims, expected {s['dims']}")
            pending.append(UpdateOne(
                {"_id": chunk["_id"]},
                {"$set": {
                    "section_id":   chunk["section_id"],
                    "part_index":   chunk["part_index"],
                    "part_total":   chunk["part_total"],
                    "act_id":       chunk.get("act_id"),
                    "jurisdiction": chunk.get("jurisdiction"),
                    "is_dead_law":  bool(chunk.get("is_dead_law")),
                    "embedding":    to_bindata(vector),
                    "provider":     args.provider,
                    "model":        s["model"],
                    "dims":         s["dims"],
                }},
                upsert=True,
            ))
        if len(pending) >= WRITE_BATCH:
            flush()
        bar.update(len(batch))
    flush()
    bar.close()

    print(f"\n  documents touched : {written:,}")
    print(f"  {collection} now holds : {col.count_documents({}):,}")
    print(f"  elapsed           : {time.time() - started:,.0f}s")
    print(f"\n  Next: python backend/scripts/rag/create_index.py --provider {args.provider}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
