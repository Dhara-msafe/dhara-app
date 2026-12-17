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
  hybrid     what the chat does with RAG switched ON: the REAL rag_retrieval
             code (citation lane, floor, core boost, merge) + curated + text

  --sweep    after the run, re-scores hybrid for a grid of floor / core boost /
             max hits from ONE vector search per question (no extra calls)
  --parser   use the chat parser's rewritten question (one extra LLM call per
             question; reports how often it fell back). Alone: every source uses it.
  --vector-raw  with --parser: curated + text use the rewrite, RAG uses the
             user's own words (what chat_router does from 17 Dec)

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
ALL_SOURCES = ["curated", "text", "today", "vec_core", "vec_all", "today_vec", "hybrid"]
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


# --------------------------------------------------------------------------
# hybrid: the backend's real rag_retrieval module
# --------------------------------------------------------------------------
def load_rag():
    """Import backend/rag_retrieval.py and switch it on for this process only.

    The backend's Vertex client reads GOOGLE_SERVICE_ACCOUNT_JSON (the JSON
    text). On a laptop the key is a file (GOOGLE_APPLICATION_CREDENTIALS), so
    its text is loaded into this process's environment — never printed or saved.
    """
    if not os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON"):
        path = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
        if path and Path(path).is_file():
            os.environ["GOOGLE_SERVICE_ACCOUNT_JSON"] = Path(path).read_text(encoding="utf-8")
    os.environ["RAG_ENABLED"] = "on"
    import rag_retrieval as rag
    return rag


def hybrid_context(rag, curated_raw: list[dict], text_raw: list[dict], vec_hits: list[dict],
                   status: str, max_hits: int) -> list[dict]:
    """Same steps as chat_router.py: merge when RAG is ok, else today's rule."""
    if status == "ok":
        db = rag.merge_db_hits(list(text_raw), list(vec_hits), max_hits)
    elif text_raw and (curated_raw or any(h.get("is_anchored") for h in text_raw)):
        db = [h for h in text_raw if h.get("is_anchored")]
    else:
        db = list(text_raw)
    return dedupe([norm_curated(h) for h in curated_raw] +
                  [norm_db(h, "vector" if h.get("source") == "vector" else "text") for h in db])


def sweep(rows: list[dict], codes: dict, rag) -> None:
    floors = [0.76, 0.77, 0.78, 0.79, 0.80, 0.81, 0.82, 0.83, 0.84, 0.86]
    boosts = [0.0, 0.005, 0.01, 0.02]
    caps = [1, 2, 3, 5]
    print("\n  SWEEP (hybrid, whole context)  floor / boost / max hits")
    print(f"  {'floor':>6} {'boost':>6} {'max':>4} {'answer ok':>10} {'hit@1':>7} {'abstain ok':>11} "
          f"{'wrong-state ok':>15} {'avg noise':>10}")
    best = None
    for f in floors:
        for b in boosts:
            for c in caps:
                ans = ab = ws = h1 = noise = n_ans = n_ab = n_ws = 0
                for r in rows:
                    ranked, verdict = rag.rank_sections([dict(x) for x in r["cands"]], f, b)
                    vec = [x["hit"] for x in ranked[:c]] if verdict == "ok" else []
                    ctx = hybrid_context(rag, r["cur_raw"], r["txt_raw"], vec,
                                         "ok" if (verdict == "ok" and not r["citation"]) else "skip", c)
                    sc = score(r["q"], ctx, 99, codes)
                    k = r["q"]["kind"]
                    if k in ("answer", "citation"):
                        n_ans += 1; ans += sc["pass"]; h1 += sc["hit1"]; noise += sc.get("noise", 0)
                    elif k == "abstain":
                        n_ab += 1; ab += sc["pass"]
                    elif k == "wrong_state":
                        n_ws += 1; ws += sc["pass"]
                pct = lambda a, n: 100 * a / n if n else 0.0
                line = (pct(ans, n_ans), pct(h1, n_ans), pct(ab, n_ab), pct(ws, n_ws), noise / max(1, n_ans))
                print(f"  {f:6.2f} {b:6.3f} {c:4d} {line[0]:9.1f}% {line[1]:6.1f}% {line[2]:10.1f}% "
                      f"{line[3]:14.1f}% {line[4]:10.1f}")
                key = (line[0] + line[2] + line[3], line[1], -line[4])
                if best is None or key > best[0]:
                    best = (key, f, b, c, line)
    _, f, b, c, line = best
    print(f"\n  best by (answer ok + abstain ok + wrong-state ok), then hit@1, then less noise:")
    print(f"    RAG_FLOOR={f}  RAG_CORE_BOOST={b}  RAG_MAX_HITS={c}  ->  answer {line[0]:.1f}%  "
          f"hit@1 {line[1]:.1f}%  abstain {line[2]:.1f}%  wrong-state {line[3]:.1f}%  noise {line[4]:.1f}")
    print("    (a choice for the owner, not applied anywhere)")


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
    # Load the service account and the rag module BEFORE the backend modules,
    # so the backend's settings see Vertex AI (as on the server) and the parser
    # uses the same Gemini model as production.
    rag = load_rag() if ("hybrid" in args.sources or args.sweep or args.parser) else None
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
    if rag is not None:
        if not await rag.verify_index(src.adb):
            sys.exit(f"FAIL  rag not ready: {rag._ready_reason}")
        cfg = rag.settings()
        print(f"  rag             : floor {cfg['floor']}  boost {cfg['core_boost']}  max hits {cfg['max_hits']}"
              f"  ({len(rag.CORE_ACTS)} core Acts)  embed text: {'raw question (text search: parser)' if args.vector_raw else ('parser' if args.parser else 'raw question')}\n")
    parse_query = None
    parser_fallbacks = 0
    if args.parser:
        # The backend's settings module insists on these two app settings at
        # import time; the parser uses neither. In-process placeholders only:
        # this script never touches the app database or signs anything.
        os.environ.setdefault("DB_NAME", "eval-not-used")
        os.environ.setdefault("JWT_SECRET", "eval-not-used")
        from engine.query_parser import parse_query
        from services.llm_client import light_model
        print(f"  parser model    : {' / '.join(light_model())}  (same call the chat makes; "
              f"'today' and 'hybrid' both use its rewrite, as the chat does)\n")
    sweep_rows: list[dict] = []
    results, timing = [], {s: [] for s in args.sources}
    for q in qs:
        st, text_q = q.get("state"), q["question"]
        row = {"id": q["id"], "kind": q["kind"], "question": text_q, "state": st}
        hits: dict = {}

        retr_q = text_q
        if parse_query is not None:
            lq = await parse_query(text_q, "en")
            retr_q = getattr(lq, "normalized_query", None) or text_q
            if retr_q.strip().lower() == text_q.strip().lower():
                parser_fallbacks += 1
            row["retrieval_text"] = retr_q
        t = time.time(); cur = src.curated(retr_q, st); timing.setdefault("curated", []).append(time.time() - t)
        hits["curated"] = cur
        cur_raw = src.corpus.retrieve(retr_q, limit=3) + (src.corpus.retrieve_state(retr_q, st, limit=2) if st else [])
        txt_raw: list = []
        if any(s in args.sources for s in ("text", "today", "today_vec", "hybrid")) or args.sweep:
            t = time.time()
            try:
                txt_raw = await src.corpus_db.retrieve_db(src.adb, retr_q, state_code=st, limit=3)
            except Exception as e:
                print(f"  {q['id']}: text search failed: {type(e).__name__}: {str(e)[:120]}")
                txt_raw = []
            txt = [norm_db(h, "text") for h in txt_raw]
            timing.setdefault("text", []).append(time.time() - t)
            hits["text"] = txt
            hits["today"] = dedupe(apply_today_rule(cur, txt))
        if rag is not None:
            t = time.time()
            vec_q = text_q if args.vector_raw else retr_q
            vh, meta = await rag.retrieve_vector(src.adb, vec_q, state_code=st, user_id="eval")
            hits["hybrid"] = hybrid_context(rag, cur_raw, txt_raw, vh, meta["status"], rag.settings()["max_hits"])
            timing.setdefault("hybrid", []).append(time.time() - t)
            row["rag"] = {k: meta.get(k) for k in ("status", "top_score", "ms", "hits")}
            if args.sweep:
                citation = rag.is_citation_query(vec_q)
                cands = []
                if not citation:
                    vec, _ = await rag.embed_query(vec_q)           # cached: no new call
                    if vec is not None:
                        cfg = dict(rag.settings(), chunk_limit=40, num_candidates=150)
                        secs = rag._collapse(await rag._search_chunks(src.adb, vec, rag._jurisdictions(st), cfg))
                        docs = {str(d["_id"]): d for d in await src.adb.legal_sections.find(
                            {"_id": {"$in": [x["section_id"] for x in secs]}}, rag._PROJ).to_list(None)}
                        for x in secs:
                            d = docs.get(x["section_id"])
                            if d:
                                h = src.corpus_db._shape(d, x["score"], None, is_anchored=False)
                                h["source"] = "vector"
                                cands.append({**x, "hit": h})
                sweep_rows.append({"q": q, "cur_raw": cur_raw, "txt_raw": txt_raw,
                                   "cands": cands, "citation": citation})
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
            row[s] = score(q, h, args.k if s not in ("today", "today_vec", "hybrid") else 99, src.codes)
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

    if "hybrid" in args.sources:
        st_count: dict = {}
        for r in results:
            s_ = (r.get("rag") or {}).get("status", "-")
            st_count[s_] = st_count.get(s_, 0) + 1
        print(f"\n  hybrid RAG outcomes: {st_count}")
    if args.parser:
        print(f"  parser: kept the raw question (fallback or no change) on {parser_fallbacks}/{len(results)}")
    if args.sweep and rag is not None:
        sweep(sweep_rows, src.codes, rag)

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
    ap.add_argument("--sweep", action="store_true", help="grid of floor/boost/max hits for hybrid")
    ap.add_argument("--parser", action="store_true", help="use the parser's rewrite, as the chat does")
    ap.add_argument("--vector-raw", action="store_true",
                    help="with --parser: RAG searches with the user's own words, text search with the rewrite")
    args = ap.parse_args()
    if args.vector_raw and not args.parser:
        ap.error("--vector-raw only makes sense with --parser")
    return asyncio.run(run(args))


if __name__ == "__main__":
    raise SystemExit(main())
