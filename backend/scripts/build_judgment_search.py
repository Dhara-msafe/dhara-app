"""Make the search index that Advocate Studio's judgment research uses.

    python scripts/build_judgment_search.py read  heads.jsonl.gz     # about 23 GB is downloaded, nothing is kept but the result
    python scripts/build_judgment_search.py load  heads.jsonl.gz     # into CORPUS_DB_NAME
    python scripts/build_judgment_search.py embed                    # shows the cost; add --yes to spend it
    python scripts/build_judgment_search.py index                    # the Atlas vector index

`read` takes the opening part of every reported Supreme Court judgment: the names,
the law reporter's summary of what was held, and the Acts and cases it lists. The
search runs over these. The paragraphs an answer quotes come from the full judgment,
which the server fetches when it is needed.

`embed` uses the same model and settings as rag_retrieval.py (Gemini on Vertex AI in
Mumbai). Without it, research still works, by words only.

Source: Indian Supreme Court Judgments, Registry of Open Data on AWS, CC BY 4.0.
Run it again after scripts/build_case_index.py; `load` and `embed` add only what is new.
"""
import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import tarfile
import tempfile
import urllib.request
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from datetime import date
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(BACKEND), str(BACKEND / "scripts" / "rag")]

TAR = "https://indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com/data/tar/year={}/english/english.tar"
MAX_PAGES, MAX_CHARS = 14, 14_000
CHUNK, OVERLAP = 2_000, 200
# Where the summary ends and the judgment starts, in the layouts used since 1950.
_ENDS = re.compile(r"^(?:.{0,40}\b(?:APPELLATE|ORIGINAL|ADVISORY|INHERENT|REVIEW)\s+J[UI1l]RISD\w+|Case Arising From|Appearances for Parties|"
                   r".{0,20}Judgments?\s*/\s*Orders? of the Supreme Court|.{0,30}(?:Judgment|Order) of the Court (?:was|were) delivered).*$", re.I | re.M)
_LAYOUT = re.compile(r"^\W*[A-Hc]?\W*$|SUPREME COURT REPORTS|^\W*[A-H]?\s*\d{1,4}\s*[A-H]?\W*$", re.I)


def opening(pages: list[str]) -> str:
    """The names and the reporter's summary, without page headers and margin letters."""
    text = "\n".join(line.strip() for page in pages for line in page.splitlines() if not _LAYOUT.search(line.strip()))
    end = _ENDS.search(text, 300)
    text = text[:end.start()] if end else text[:6_000]
    text = re.sub(r"(?<=[a-z])-\s*\n(?=[a-z])", "", text)
    return " ".join(text.split())[:MAX_CHARS]


def chunks(text: str) -> list[str]:
    out, start = [], 0
    while start < len(text):
        end = min(len(text), start + CHUNK)
        if end < len(text):
            end = max(text.rfind(" ", start + CHUNK // 2, end), start + CHUNK // 2)
        out.append(text[start:end].strip())
        if end == len(text):
            break
        start = end - OVERLAP
    return out


def _read_pdf(item: tuple[str, bytes]) -> tuple[str, str]:
    import pypdfium2 as pdfium

    try:
        pdf = pdfium.PdfDocument(item[1])
        return item[0], opening([pdf[i].get_textpage().get_text_bounded() for i in range(min(len(pdf), MAX_PAGES))])
    except Exception:
        return item[0], ""


def _fetch(year: int):
    f = tempfile.TemporaryFile()
    with urllib.request.urlopen(TAR.format(year), timeout=300) as r:
        size = int(r.headers["Content-Length"])
        while block := r.read(1 << 20):
            f.write(block)
    if f.tell() != size:
        raise OSError(f"{year}: the download was cut short")
    f.seek(0)
    return f


def read(path: str) -> None:
    seen: set[str] = set()
    empty = 0
    years = list(range(1950, date.today().year + 1))
    with gzip.open(path, "wt", encoding="utf-8") as out, ProcessPoolExecutor() as pool, ThreadPoolExecutor(4) as net:
        waiting = {y: net.submit(_fetch, y) for y in years[:4]}  # a few years ahead, not all: they fill the disk
        for n, year in enumerate(years):
            with waiting.pop(year).result() as f, tarfile.open(fileobj=f) as tar:
                if n + 4 < len(years):
                    waiting[years[n + 4]] = net.submit(_fetch, years[n + 4])
                batch: list[tuple[str, bytes]] = []

                def flush() -> int:
                    bad = 0
                    for key, text in pool.map(_read_pdf, batch, chunksize=4):
                        bad += len(text) < 200
                        out.write(json.dumps({"_id": key, "text": text}, ensure_ascii=False) + "\n")
                    batch.clear()
                    return bad

                for m in tar:
                    key = Path(m.name).name.removesuffix("_EN.pdf")
                    if m.isfile() and m.name.endswith("_EN.pdf") and key not in seen:
                        seen.add(key)
                        batch.append((key, tar.extractfile(m).read()))
                        if len(batch) >= 200:
                            empty += flush()
                empty += flush()
            print(year, len(seen), f"without text: {empty}", flush=True)


def _db():
    from dotenv import load_dotenv
    from pymongo import MongoClient

    load_dotenv(BACKEND / ".env")
    return MongoClient(os.environ["MONGO_URL"])[os.environ["CORPUS_DB_NAME"]]


def _cited(rows: list[dict]) -> dict[str, list[str]]:
    """For each judgment, the reported judgments its summary names. A case that
    many others rely on is found this way even when its own summary is short."""
    from advocate_studio import case_law, citations

    with gzip.open(case_law.SEED, "rt", encoding="utf-8") as f:
        next(f)
        index = {r["_id"]: r for r in map(case_law._row, map(json.loads, f))}
    by_key: dict[str, list[str]] = {}
    for r in index.values():
        keys = [r["scr_key"], r["neutral_key"]]
        if r["scr_key"]:  # also when the volume was left out
            kind, year, _, part, page = r["scr_key"].split("|")
            keys.append("|".join([kind, year, "?", part, page]))
        for key in filter(None, keys):
            by_key.setdefault(key, []).append(r["_id"])
    out = {}
    for row in rows:
        found = {i for c in citations.find(row["text"]) if c["name"] for ref in c["refs"] for i in by_key.get(ref["key"], [])
                 if citations.same_case(c["name"], index[i]["petitioner"], index[i]["respondent"]) >= 0.6}
        out[row["_id"]] = sorted(found - {row["_id"]})
    return out


def load(path: str) -> None:
    from pymongo import ReplaceOne

    from advocate_studio.judgment_search import COMMON, bare_words

    db = _db()
    with gzip.open(path, "rt", encoding="utf-8") as f:
        rows = [r for r in map(json.loads, f) if len(r["text"]) >= 200]
    parts = [rows[i:i + 500] for i in range(0, len(rows), 500)]
    seen: Counter = Counter()
    with ProcessPoolExecutor() as pool:
        for part, cited in zip(parts, pool.map(_cited, parts)):
            db.judgment_heads.bulk_write([ReplaceOne({"_id": r["_id"]}, {
                **r, "cites": cited[r["_id"]], "sha": hashlib.sha256(r["text"].encode()).hexdigest()}, upsert=True) for r in part], ordered=False)
            for r in part:
                seen.update(set(bare_words(r["text"])))
    db.judgment_heads.create_index([("text", "text")], default_language="english", name="words")
    # Words in a great many summaries make the search slow and do not help it.
    common = sorted(w for w, n in seen.items() if n > len(rows) * 0.12)
    db.judgment_search_info.replace_one({"_id": COMMON}, {"_id": COMMON, "words": common}, upsert=True)
    print(f"{db.judgment_heads.count_documents({}):,} judgments can be searched")


def embed(yes: bool) -> None:
    import providers as P  # scripts/rag/providers.py
    from pymongo import ReplaceOne

    db, s = _db(), P.spec("gemini")
    have = {(v["case_id"], v["sha"]) for v in db.judgment_vectors.find({"part": 0}, {"case_id": 1, "sha": 1})}
    todo = [r for r in db.judgment_heads.find({}, {"text": 1, "sha": 1}) if (r["_id"], r["sha"]) not in have]
    chars = sum(len(c) for r in todo for c in chunks(r["text"]))
    print(f"{len(todo):,} judgments, about {chars / 4e6:.0f} million tokens, about ${chars / 4e6 * s['usd_per_million']:.2f}")
    if not yes or not todo:
        return

    def one(r: dict) -> None:
        parts = chunks(r["text"])
        vectors = P.embed_documents("gemini", parts)
        db.judgment_vectors.delete_many({"case_id": r["_id"]})
        # Part 0 is written last: a judgment that stopped half way is done again.
        for i in reversed(range(len(parts))):
            db.judgment_vectors.bulk_write([ReplaceOne({"_id": f"{r['_id']}#{i}"}, {
                "_id": f"{r['_id']}#{i}", "case_id": r["_id"], "part": i, "sha": r["sha"], "model": s["model"], "dims": s["dims"],
                "embedding": vectors[i]}, upsert=True)])

    with ThreadPoolExecutor(8) as pool:
        for n, _ in enumerate(pool.map(one, todo), 1):
            if n % 1000 == 0:
                print(f"{n:,} done", flush=True)


def index() -> None:
    from pymongo.operations import SearchIndexModel

    definition = {"fields": [{"type": "vector", "path": "embedding", "numDimensions": 1536, "similarity": "cosine"}]}
    try:
        _db().judgment_vectors.create_search_index(SearchIndexModel(definition=definition, name="judgment_vectors_idx", type="vectorSearch"))
        print("The index is being made. Atlas shows when it is ready.")
    except Exception as exc:
        print(f"Not possible from here ({type(exc).__name__}). In Atlas, make a vector search index on judgment_vectors, "
              f"named judgment_vectors_idx, with:\n{json.dumps(definition, indent=2)}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["read", "load", "embed", "index"])
    ap.add_argument("file", nargs="?")
    ap.add_argument("--yes", action="store_true")
    a = ap.parse_args()
    if a.step in ("read", "load") and not a.file:
        ap.error("give the file name")
    {"read": lambda: read(a.file), "load": lambda: load(a.file), "embed": lambda: embed(a.yes), "index": index}[a.step]()
