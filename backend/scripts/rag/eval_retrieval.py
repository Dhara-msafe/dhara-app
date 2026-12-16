#!/usr/bin/env python3
"""
eval_retrieval.py - measure retrieval on the dev set, source by source.

READ-ONLY. It queries Atlas and Vertex and changes nothing. The only file it
writes is a results file next to itself (*.jsonl, which git ignores).

    python backend/scripts/rag/eval_retrieval.py
    python backend/scripts/rag/eval_retrieval.py --only F01 P01 T03
    python backend/scripts/rag/eval_retrieval.py --sources curated text today

It imports the backend's REAL retrieval code (corpus.py and corpus_db.py), so
"today" measures what the chat on this checkout actually does. Run it on a
checkout of feature/ask-dhara or independent/main to measure what is live.

Sources, each scored against devset.json:
  curated    corpus.py keyword retrieval, central + the user's state
  text       corpus_db.retrieve_db: $text search on legal_sections
  today      curated + text after the chat's anchored-preference rule
             (chat_router.py: non-anchored DB hits are dropped whenever the
             curated corpus found anything)
  vec_core   Gemini vector search, 29 core Acts only  (Monday's filter)
  vec_all    Gemini vector search, ALL Acts that apply: central + user's state
  today_vec  today + vec_all, no rule between them   (upper bound for hybrid)

Scoring
  answer / citation  hit@1 and hit@k: is an expected section ranked 1st / in top k
  abstain            pass if the source cites nothing (vector always returns
                     something - its top score is recorded for calibration)
  wrong_state        pass if nothing cited comes from a state that is not the user's
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

HERE    = Path(__file__).resolve().parent
ROOT    = HERE.parents[2]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(BACKEND))

import providers as P  # noqa: E402  (also loads backend/.env)

DEVSET    = HERE / "devset.json"
CORE_ACTS = HERE / "core_acts.json"
ALL_SOURCES = ["curated", "text", "today", "vec_core", "vec_all", "today_vec"]
_SEC = re.compile(r"(?:Section|Article)\s+([0-9]+[A-Za-z]*)")


# --------------------------------------------------------------------------
# normalising hits to (act text, section base, jurisdiction)
# --------------------------------------------------------------------------
def sec_base(s: str) -> str:
    m = re.match(r"[0-9]+[A-Z]*", (s or "").strip().upper())
    return m.group(0) if m else (s or "").strip().upper()


def norm_curated(it: dict) -> dict:
    cit = it.get("citation") or ""
    m = _SEC.search(cit)
    act = cit.split(", Section")[0].split(", Article")[0]
    if "Article" in cit and "onstitution" not in act:
        act = "Constitution " + act
    return {"act": act or (it.get("act") or ""), "section": sec_base(m.group(1)) if m else "",
            "jurisdiction": "CENTRAL" if not it.get("state") else it["state"],
            "label": it.get("short_label") or cit[:40], "anchored": True, "src": "curated"}


def norm_db(h: dict, src: str) -> dict:
    return {"act": h.get("act_name") or "", "section": sec_base(h.get("section_number") or ""),
            "jurisdiction": h.get("jurisdiction") or "CENTRAL",
            "label": f"{(h.get('act_name') or '?')[:38]} s.{h.get('section_number')}",
            "anchored": bool(h.get("is_anchored")), "src": src, "score": h.get("_score")}


def is_match(hit: dict, expected: list[dict]) -> bool:
    for e in expected:
        if e["act"].lower() in hit["act"].lower() and hit["section"] == sec_base(e["section"]):
            return True
    return False


# --------------------------------------------------------------------------
# sources
# --------------------------------------------------------------------------
class Sources:
    def __init__(self, k: int):
        self.k = k
        import corpus
        import corpus_db
        from motor.motor_asyncio import AsyncIOMotorClient
        from pymongo import MongoClient
        self.corpus, self.corpus_db = corpus, corpus_db
        url, name = os.environ.get("MONGO_URL"), os.environ.get("CORPUS_DB_NAME")
        if not (url and name):
            sys.exit("FAIL  MONGO_URL or CORPUS_DB_NAME missing from backend/.env")
        self.adb = AsyncIOMotorClient(url, serverSelectionTimeoutMS=15000)[name]
        self.sdb = MongoClient(url, serverSelectionTimeoutMS=15000)[name]
        self.core = json.loads(CORE_ACTS.read_text(encoding="utf-8"))["act_ids"]
        self.codes = corpus_db.STATE_CODE_TO_JURISDICTION

    def curated(self, q: str, state: str | None) -> list[dict]:
        hits = self.corpus.retrieve(q, limit=3)
        if state:
            hits = hits + self.corpus.retrieve_state(q, state, limit=2)
        return [norm_curated(h) for h in hits]

    async def text(self, q: str, state: str | None) -> list[dict]:
        hits = await self.corpus_db.retrieve_db(self.adb, q, state_code=state, limit=3)
        return [norm_db(h, "text") for h in hits]

    def vector(self, qvec: list[float], state: str | None, core_only: bool) -> list[dict]:
        clauses: list[dict] = [{"is_dead_law": {"$ne": True}}]
        if core_only:
            clauses.append({"act_id": {"$in": self.core}})
        else:
            jur = ["CENTRAL"] + ([self.codes.get(state.upper(), state)] if state else [])
            clauses.append({"jurisdiction": {"$in": jur}})
        s = P.spec("gemini")
        rows = list(self.sdb[s["collection"]].aggregate([
            {"$vectorSearch": {"index": s["index"], "path": "embedding", "queryVector": qvec,
                               "numCandidates": 300, "limit": 40, "filter": {"$and": clauses}}},
            {"$project": {"section_id": 1, "score": {"$meta": "vectorSearchScore"}}},
        ]))
        best: dict = {}
        for r in rows:                                    # chunks -> sections, best part wins
            if r["section_id"] not in best or r["score"] > best[r["section_id"]]:
                best[r["section_id"]] = r["score"]
        top = sorted(best.items(), key=lambda kv: -kv[1])[: self.k]
        docs = {d["_id"]: d for d in self.sdb["legal_sections"].find(
            {"_id": {"$in": [sid for sid, _ in top]}},
            {"act_name": 1, "section_number": 1, "jurisdiction": 1})}
        out = []
        for sid, score in top:
            d = docs.get(sid, {})
            h = norm_db({**d, "_score": score}, "vec_core" if core_only else "vec_all")
            out.append(h)
        return out


def apply_today_rule(curated: list[dict], text: list[dict]) -> list[dict]:
    """chat_router.py anchored-preference rule: if the curated corpus found
    anything, or any DB hit is anchored, keep only anchored DB hits."""
    if text and (curated or any(h["anchored"] for h in text)):
        text = [h for h in text if h["anchored"]]
    return curated + text


def dedupe(hits: list[dict]) -> list[dict]:
    seen, out = set(), []
    for h in hits:
        key = (h["act"].lower()[:40], h["section"])
        if key not in seen:
            seen.add(key)
            out.append(h)
    return out


# --------------------------------------------------------------------------
# scoring
# --------------------------------------------------------------------------
def score(q: dict, hits: list[dict], k: int, codes: dict) -> dict:
    kind = q["kind"]
    r = {"n": len(hits), "labels": [h["label"] for h in hits[:k]]}
    if kind in ("answer", "citation"):
        r["hit1"] = bool(hits) and is_match(hits[0], q["expected"])
        r["hitk"] = any(is_match(h, q["expected"]) for h in hits[:k])
        r["noise"] = sum(1 for h in hits[:k] if not is_match(h, q["expected"]))
        r["pass"] = r["hitk"]
    elif kind == "abstain":
        r["pass"] = len(hits) == 0
    elif kind == "wrong_state":
        r["pass"] = all(own_jurisdiction(h, q.get("state"), codes) for h in hits)
        r["foreign"] = [h["label"] for h in hits if not own_jurisdiction(h, q.get("state"), codes)]
    if hits and hits[0].get("score") is not None and hits[0]["src"].startswith("vec"):
        r["top_score"] = round(hits[0]["score"], 4)
    return r


def own_jurisdiction(h: dict, state: str | None, codes: dict) -> bool:
    """Central law, or the user's own state (curated uses codes, the corpus names)."""
    j = (h.get("jurisdiction") or "CENTRAL").upper()
    if j == "CENTRAL":
        return True
    if not state:
        return False
    return j in (state.upper(), codes.get(state.upper(), "").upper())


# --------------------------------------------------------------------------
def provenance() -> str:
    try:
        head = subprocess.run(["git", "-C", str(ROOT), "log", "-1", "--format=%h %s"],
                              capture_output=True, text=True, timeout=10).stdout.strip()
        branch = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--abbrev-ref", "HEAD"],
                                capture_output=True, text=True, timeout=10).stdout.strip()
        return f"{branch} @ {head}"
    except Exception:
        return "(git unavailable)"


async def run(args) -> int:
    dev = json.loads(DEVSET.read_text(encoding="utf-8"))
    qs = [q for q in dev["questions"] if not args.only or q["id"] in args.only]
    src = Sources(args.k)
    curated_items = max(
        (v for v in vars(src.corpus).values()
         if isinstance(v, list) and v and isinstance(v[0], dict) and "citation" in v[0]),
        key=len, default=[])
    print(f"  code under test : {provenance()}")
    print(f"  curated corpus  : {len(curated_items)} entries")
    print(f"  dev set         : {dev.get('version')}  ({len(qs)} questions)")
    print(f"  sources         : {', '.join(args.sources)}\n")

    need_vec = any(s.startswith("vec") or s == "today_vec" for s in args.sources)
    results, timing = [], {s: [] for s in args.sources}
    for q in qs:
        st, text_q = q.get("state"), q["question"]
        row = {"id": q["id"], "kind": q["kind"], "question": text_q, "state": st}
        hits: dict = {}

        t = time.time(); cur = src.curated(text_q, st); timing.setdefault("curated", []).append(time.time() - t)
        hits["curated"] = cur
        if any(s in args.sources for s in ("text", "today", "today_vec")):
            t = time.time()
            try:
                txt = await src.text(text_q, st)
            except Exception as e:
                print(f"  {q['id']}: text search failed: {type(e).__name__}: {str(e)[:120]}")
                txt = []
            timing.setdefault("text", []).append(time.time() - t)
            hits["text"] = txt
            hits["today"] = dedupe(apply_today_rule(cur, txt))
        if need_vec:
            t = time.time(); qvec = P.embed_query("gemini", text_q); emb = time.time() - t
            if "vec_core" in args.sources:
                t = time.time(); hits["vec_core"] = src.vector(qvec, st, True)
                timing.setdefault("vec_core", []).append(emb + time.time() - t)
            if any(s in args.sources for s in ("vec_all", "today_vec")):
                t = time.time(); hits["vec_all"] = src.vector(qvec, st, False)
                timing.setdefault("vec_all", []).append(emb + time.time() - t)
            if "today_vec" in args.sources:
                hits["today_vec"] = dedupe(hits.get("today", []) + hits["vec_all"])

        for s in args.sources:
            h = hits.get(s, [])
            row[s] = score(q, h, args.k if s not in ("today", "today_vec") else 99, src.codes)
        results.append(row)

        marks = "  ".join(f"{s}:{'✓' if row[s].get('pass') else '✗'}" for s in args.sources)
        print(f"  {q['id']:4} {marks}   {text_q[:60]}")
        if args.verbose:
            for s in args.sources:
                print(f"         {s:9} {row[s]['labels']}")

    # ---------------- summary
    print("\n  " + "-" * 92)
    print(f"  {'source':10} {'answer hit@1':>13} {'answer hit@k':>13} {'abstain ok':>11} "
          f"{'wrong-state ok':>15} {'avg noise':>10} {'avg ms':>8}")
    for s in args.sources:
        ans = [r[s] for r in results if r["kind"] in ("answer", "citation")]
        abst = [r[s] for r in results if r["kind"] == "abstain"]
        ws = [r[s] for r in results if r["kind"] == "wrong_state"]
        pct = lambda xs, key: f"{100 * sum(x[key] for x in xs) / len(xs):5.1f}%" if xs else "   - "
        noise = f"{sum(x.get('noise', 0) for x in ans) / len(ans):.1f}" if ans else "-"
        ms = f"{1000 * sum(timing.get(s, [0])) / max(1, len(timing.get(s, []))):.0f}" if timing.get(s) else "-"
        print(f"  {s:10} {pct(ans, 'hit1'):>13} {pct(ans, 'hitk'):>13} {pct(abst, 'pass'):>11} "
              f"{pct(ws, 'pass'):>15} {noise:>10} {ms:>8}")
    print(f"\n  answer = {sum(1 for r in results if r['kind'] in ('answer','citation'))} answerable questions; "
          f"hit@k uses top {args.k} for single sources, the whole context for today/today_vec")

    vec = [s for s in ("vec_all", "vec_core") if s in args.sources]
    if vec:
        s = vec[0]
        a = [r[s].get("top_score") for r in results if r["kind"] in ("answer", "citation") and r[s].get("top_score")]
        x = [r[s].get("top_score") for r in results if r["kind"] == "abstain" and r[s].get("top_score")]
        if a and x:
            print(f"\n  calibration ({s} top score): answerable {min(a):.3f}-{max(a):.3f} "
                  f"(median {sorted(a)[len(a)//2]:.3f}) | should-abstain {min(x):.3f}-{max(x):.3f}")

    out = HERE / f"eval_{time.strftime('%Y%m%d_%H%M%S')}.jsonl"
    with out.open("w", encoding="utf-8") as fh:
        for r in results:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"\n  per-question results: {out.name}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", help="question ids, e.g. F01 P01")
    ap.add_argument("--sources", nargs="*", default=ALL_SOURCES, choices=ALL_SOURCES)
    ap.add_argument("-k", "--k", type=int, default=3)
    ap.add_argument("-v", "--verbose", action="store_true", help="print the hits per source")
    args = ap.parse_args()
    return asyncio.run(run(args))


if __name__ == "__main__":
    raise SystemExit(main())
