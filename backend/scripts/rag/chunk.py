#!/usr/bin/env python3
"""
chunk.py - split the DHARA legal corpus into embedding-sized chunks.

Reads   backend/corpus_seed/legal_sections.jsonl.gz   (70,397 sections)
Writes  backend/scripts/rag/chunks.jsonl              (*.jsonl is gitignored)

No network. No database. No cost. Safe to re-run; output is overwritten.

    python backend/scripts/rag/chunk.py                # whole corpus
    python backend/scripts/rag/chunk.py --subset       # core Acts only (pipeline test)
    python backend/scripts/rag/chunk.py --limit 500    # first 500 sections

Every chunk carries a citation header so the embedding knows which Act and
section it came from:

    The Bharatiya Nyaya Sanhita, 2023 - Section 85: Cruelty by husband...

    <text>

Chunk _id is deterministic (<section_id>#<part>), so embedding is resumable
and re-running never duplicates a document.
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
import sys
from pathlib import Path

# --------------------------------------------------------------------------
# config
# --------------------------------------------------------------------------
SPLIT_THRESHOLD = 2000   # chars; 88.5% of sections are under this and stay whole
OVERLAP         = 200    # chars carried from the previous chunk, for split sections
MIN_CHARS       = 1      # skip sections with no usable text

ROOT      = Path(__file__).resolve().parents[3]
SEED      = ROOT / "backend" / "corpus_seed" / "legal_sections.jsonl.gz"
OUT       = Path(__file__).resolve().parent / "chunks.jsonl"

# Acts used for the subset run. Matched as lowercase substrings of act_name.
SUBSET_PATTERNS = [
    "bharatiya nyaya sanhita",
    "bharatiya nagarik suraksha sanhita",
    "bharatiya sakshya adhiniyam",
    "indian penal code",
    "code of criminal procedure",
    "indian evidence act",
    "information technology act",
    "dowry prohibition",
    "protection of women from domestic violence",
    "sexual harassment of women at workplace",
    "protection of children from sexual offences",
    "juvenile justice",
    "indecent representation of women",
    "immoral traffic",
    "prohibition of child marriage",
    "medical termination of pregnancy",
    "maternity benefit",
    "equal remuneration",
    "hindu marriage",
    "special marriage",
    "hindu succession",
    "family courts",
    "legal services authorities",
    "motor vehicles act",
    "consumer protection",
    "right to information",
    "scheduled castes and the scheduled tribes",
    "transgender persons",
    "mental healthcare",
    "senior citizens",
    "constitution of india",
]

# --------------------------------------------------------------------------
# text handling
# --------------------------------------------------------------------------
_WS       = re.compile(r"[ \t]+")
_STARS    = re.compile(r"(?:\*[ \t]*){2,}")      # India Code "* * *" omission markers
_BLANKS   = re.compile(r"\n{3,}")
_SENTENCE = re.compile(r"(?<=[.;:])\s+")


def clean(text: str) -> str:
    """Light normalisation only. Deliberately does not strip footnote brackets:
    over-cleaning statutory text risks removing real content."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _STARS.sub(" ", text)
    text = _WS.sub(" ", text)
    text = _BLANKS.sub("\n\n", text)
    return text.strip()


def build_header(doc: dict) -> str:
    act = (doc.get("act_name") or "").strip()
    num = (doc.get("section_number") or "").strip()
    head = (doc.get("section_heading") or "").strip()
    parts = []
    if act:
        parts.append(act)
    if num:
        parts.append(f"Section {num}")
    line = " - ".join(parts) if parts else "Untitled provision"
    if head:
        line = f"{line}: {head}"
    return line


def to_atoms(text: str, limit: int) -> list[str]:
    """Break text into pieces no longer than `limit`, preferring natural
    boundaries: paragraph, then sentence, then a hard cut as last resort."""
    atoms: list[str] = []
    for para in (p.strip() for p in text.split("\n")):
        if not para:
            continue
        if len(para) <= limit:
            atoms.append(para)
            continue
        buf = ""
        for sent in _SENTENCE.split(para):
            sent = sent.strip()
            if not sent:
                continue
            if len(sent) > limit:
                if buf:
                    atoms.append(buf)
                    buf = ""
                for i in range(0, len(sent), limit):
                    atoms.append(sent[i:i + limit])
            elif not buf:
                buf = sent
            elif len(buf) + 1 + len(sent) <= limit:
                buf = f"{buf} {sent}"
            else:
                atoms.append(buf)
                buf = sent
        if buf:
            atoms.append(buf)
    return atoms


def pack(atoms: list[str], limit: int, overlap: int) -> list[str]:
    """Greedily fill chunks up to `limit`, carrying `overlap` chars of context
    from the previous chunk so a provision split mid-clause stays readable."""
    chunks: list[str] = []
    buf = ""
    for atom in atoms:
        if not buf:
            buf = atom
        elif len(buf) + 1 + len(atom) <= limit:
            buf = f"{buf} {atom}"
        else:
            chunks.append(buf)
            tail = buf[-overlap:].strip() if overlap else ""
            candidate = f"{tail} {atom}".strip() if tail else atom
            buf = candidate if len(candidate) <= limit else atom
    if buf:
        chunks.append(buf)
    return chunks


def chunk_section(doc: dict) -> list[str]:
    """Return the list of embed-ready texts for one section."""
    body = clean(doc.get("section_text") or "")
    if len(body) < MIN_CHARS:
        return []
    header = build_header(doc)
    prefix = f"{header}\n\n"
    whole = prefix + body
    if len(whole) <= SPLIT_THRESHOLD:
        return [whole]
    room = SPLIT_THRESHOLD - len(prefix)
    if room < 200:                      # pathological header; give the body its own room
        room = SPLIT_THRESHOLD // 2
    pieces = pack(to_atoms(body, room), room, OVERLAP)
    return [prefix + p for p in pieces]


def wanted(doc: dict, patterns: list[str]) -> bool:
    name = (doc.get("act_name") or "").lower()
    return any(p in name for p in patterns)


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------
def main() -> int:
    ap = argparse.ArgumentParser(description="Chunk the DHARA legal corpus.")
    ap.add_argument("--subset", action="store_true",
                    help="only the core Acts listed in SUBSET_PATTERNS")
    ap.add_argument("--limit", type=int, default=0,
                    help="stop after N sections (0 = all)")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    if not SEED.exists():
        print(f"FAIL  corpus not found: {SEED}", file=sys.stderr)
        return 1

    n_sections = n_skipped = n_chunks = n_split = 0
    max_parts = 0
    total_chars = 0
    acts: set[str] = set()

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(SEED, "rt", encoding="utf-8") as src, \
         args.out.open("w", encoding="utf-8") as dst:
        for line in src:
            line = line.strip()
            if not line:
                continue
            doc = json.loads(line)
            if args.subset and not wanted(doc, SUBSET_PATTERNS):
                continue
            n_sections += 1
            if args.limit and n_sections > args.limit:
                n_sections -= 1
                break

            texts = chunk_section(doc)
            if not texts:
                n_skipped += 1
                continue

            sid = doc["_id"]
            total = len(texts)
            if total > 1:
                n_split += 1
            max_parts = max(max_parts, total)
            acts.add(doc.get("act_name") or "?")

            for i, text in enumerate(texts):
                total_chars += len(text)
                n_chunks += 1
                dst.write(json.dumps({
                    "_id":            f"{sid}#{i}",
                    "section_id":     sid,
                    "part_index":     i,
                    "part_total":     total,
                    "act_id":         doc.get("act_id"),
                    "act_name":       doc.get("act_name"),
                    "section_number": doc.get("section_number"),
                    "jurisdiction":   doc.get("jurisdiction"),
                    "is_dead_law":    bool(doc.get("is_dead_law")),
                    "text":           text,
                }, ensure_ascii=False) + "\n")

    est_tokens = total_chars / 4.0
    print(f"  sections read     : {n_sections:,}")
    print(f"  sections skipped  : {n_skipped:,}  (no usable text)")
    print(f"  distinct Acts     : {len(acts):,}")
    print(f"  chunks written    : {n_chunks:,}")
    print(f"  sections split    : {n_split:,}")
    print(f"  max parts/section : {max_parts}")
    print(f"  chars to embed    : {total_chars:,}")
    print(f"  est. tokens       : {est_tokens:,.0f}")
    print(f"  est. cost (3-small, $0.02/1M) : ${est_tokens / 1_000_000 * 0.02:,.2f}")
    print(f"  output            : {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
