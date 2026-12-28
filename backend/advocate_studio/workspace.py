"""The rules of a matter file: what is ready, what is stale and why.

A matter's working file is one document with one revision number. Checks,
reviews, task confirmations and consents each store a fingerprint of exactly
what they were given for. They are never "cleared" by hand anywhere: when the
file is read, the fingerprint is worked out again, and if it differs the check
no longer counts and the reason is shown. A missed clean-up step therefore
cannot leave an old review looking current.
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime, timezone

from advocate_studio import citations as cites
from advocate_studio.reading import find_amounts, find_dates, missing_from_source, nice_date, sha

STAGES = [
    ("instructions", "Client instructions"),
    ("documents", "Documents"),
    ("facts", "Facts and dates"),
    ("research", "Research record"),
    ("draft", "Working draft"),
    ("review", "Review and export"),
]
AUTHORITY_CHECKS = {
    "exists": "The source exists",
    "quote": "The quotation is accurate",
    "supports": "It supports the point",
    "in_force": "It was in force on the incident date",
    "treatment": "Later treatment is known",
}
_PARTS = {
    "instructions": "the client instructions",
    "documents": "the documents",
    "facts": "the facts",
    "research": "the research record",
    "draft": "the draft",
    "citations": "the citation checks",
}
_NOT_IN_DRAFT = ("draft", "citations")  # the memorandum is not built from these
_BRACKET = re.compile(r"\[(?!sic\])[^\]\n]{2,120}\]", re.I)


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def seconds_since(at: str) -> float:
    return (datetime.now(timezone.utc) - datetime.fromisoformat(at)).total_seconds()


def fingerprint(value) -> str:
    return sha(json.dumps(value, sort_keys=True, ensure_ascii=False, default=str))


def new_workspace(matter_id: str, owner_id: str) -> dict:
    return {
        "matter_id": matter_id, "owner_id": owner_id, "rev": 1,
        "created_at": now(), "updated_at": now(),
        "reviewers": [], "instructions": {}, "documents": [], "facts": [], "positions": {},
        "research": {"scope_note": "", "gaps_note": "", "issues": [], "authorities": [], "runs": []},
        "draft": None, "review": None, "orders": [], "hearings": [], "contracts": {},
        "annotations": [], "handovers": [], "citations": None,
    }


def find(items: list[dict], item_id: str) -> dict | None:
    return next((i for i in items if i["id"] == item_id), None)


# ── Fingerprints ─────────────────────────────────────────────────────────────

def parts(ws: dict) -> dict[str, str]:
    r = ws["research"]
    return {
        "instructions": fingerprint(ws["instructions"]),
        "documents": fingerprint([[d["id"], d["title"], d["kind"], d["version"], d["text_sha"], d["included"],
                                   d["exclude_reason"], acknowledged(d)] for d in ws["documents"]]),
        "facts": fingerprint([ws["positions"], [[f["id"], f["text"], f["doc_id"], f["passage"], f["topic"],
                                                 fact_state(ws, f)] for f in ws["facts"]]]),
        "research": fingerprint([r["scope_note"], r["gaps_note"], r["issues"], r["authorities"], len(r["runs"])]),
        "draft": fingerprint((ws["draft"] or {}).get("text", "")),
        "citations": fingerprint([[c["id"], citation_state(c), (c.get("check") or {}).get("at")] for c in citation_items(ws)]),
    }


def changed_parts(then: dict[str, str], current: dict[str, str]) -> list[str]:
    return [_PARTS[k] for k in _PARTS if k in then and then[k] != current[k]]


def acknowledged(doc: dict) -> bool:
    return bool(doc.get("ack")) and doc["ack"]["sha"] == doc["text_sha"]


def fact_sha(ws: dict, fact: dict) -> str:
    doc = find(ws["documents"], fact["doc_id"]) if fact["doc_id"] else None
    return fingerprint([fact["text"], fact["doc_id"], fact["passage"], fact["quote"],
                        [doc["version"], doc["text_sha"]] if doc else None])


def fact_state(ws: dict, fact: dict) -> str:
    """client | excluded | source_changed | mismatch | unchecked | checked"""
    if not fact["doc_id"]:
        return "client"
    doc = find(ws["documents"], fact["doc_id"])
    if not doc or not doc["included"]:
        return "excluded"
    if fact["doc_version"] != doc["version"]:
        return "source_changed"
    if missing_from_source(fact["text"], fact["quote"]):
        return "mismatch"
    return "checked" if fact.get("check") and fact["check"]["sha"] == fact_sha(ws, fact) else "unchecked"


# ── Conflicting facts ────────────────────────────────────────────────────────

def _live_facts(ws: dict) -> list[dict]:
    return [f for f in ws["facts"] if fact_state(ws, f) != "excluded"]


def topic_key(topic: str) -> str:
    """Positions are stored under this: a topic may hold dots, which Mongo keys may not."""
    return sha(topic)[:16]


def position_sha(ws: dict, topic: str) -> str:
    ins = ws["instructions"]
    return fingerprint([[[f["id"], f["text"], f["doc_id"], f["doc_version"]] for f in _live_facts(ws) if f["topic"] == topic],
                        ins.get("assessment_date"), ins.get("incident_date")])


def conflicts(ws: dict) -> list[dict]:
    """Facts on the same point that give different dates or amounts. Every
    record stays; the advocate may record which one the file works from."""
    out = []
    topics: dict[str, list[dict]] = {}
    for f in _live_facts(ws):
        if f["topic"]:
            topics.setdefault(f["topic"], []).append(f)
    for topic, facts in topics.items():
        dates = [frozenset(find_dates(f["text"])) for f in facts]
        amounts = [frozenset(find_amounts(f["text"])) for f in facts]
        # A fact that gives no date does not contradict one that does.
        if len({d for d in dates if d}) < 2 and len({a for a in amounts if a}) < 2:
            continue
        history = ws["positions"].get(topic_key(topic), [])
        last = history[-1] if history else None
        current = last if last and last["sha"] == position_sha(ws, topic) else None
        out.append({
            "topic": topic, "fact_ids": [f["id"] for f in facts], "position": current,
            "withdrawn": bool(last) and not current, "history": history,
        })
    return out


def chronology(ws: dict) -> list[dict]:
    assessed = ws["instructions"].get("assessment_date")
    disputed = {i for c in conflicts(ws) for i in c["fact_ids"]}
    rows = []
    for f in _live_facts(ws):
        doc = find(ws["documents"], f["doc_id"]) if f["doc_id"] else None
        for d in find_dates(f["text"]):
            rows.append({
                "date": d, "fact_id": f["id"], "text": f["text"], "state": fact_state(ws, f),
                "source": doc["title"] if doc else "Client's account", "passage": f["passage"], "page": f["page"],
                "disputed": f["id"] in disputed,
                "when": None if not assessed else "past" if d < assessed else "today" if d == assessed else "future",
            })
    return sorted(rows, key=lambda r: r["date"])


# ── Orders, contracts, handover ──────────────────────────────────────────────

def order_sha(ws: dict, order: dict) -> str:
    doc = find(ws["documents"], order["doc_id"])
    return fingerprint([order["text"], order["party"], order["received_date"],
                        [doc["version"], doc["text_sha"]] if doc else None])


def task_state(ws: dict, order: dict) -> str | None:
    task = order.get("task")
    if not task:
        return None
    if task["done_at"]:
        return "done"
    return "confirmed" if task["sha"] == order_sha(ws, order) else "reconfirm"


def contract_sha(ws: dict, contract: dict) -> str:
    doc = find(ws["documents"], contract["doc_id"])
    ins = ws["instructions"]
    return fingerprint([[doc["version"], doc["text_sha"], doc["included"]] if doc else None, contract["party"],
                        contract["schedules_read"], contract["playbook_version"], ins.get("state"), ins.get("forum")])


def contract_state(ws: dict, contract: dict) -> dict:
    stale = contract["run_sha"] != contract_sha(ws, contract)
    decisions = fingerprint([[f["id"], f["decision"]] for f in contract["findings"]])
    review = contract.get("review")
    return {
        "stale": stale,
        "open": sum(1 for f in contract["findings"] if not f["decision"]),
        "reviewed": bool(review) and not stale and review["sha"] == fingerprint([contract["run_sha"], decisions]),
        "review_sha": fingerprint([contract["run_sha"], decisions]),
    }


def manifest(ws: dict, handover: dict) -> dict:
    records = []
    for doc_id in handover["doc_ids"]:
        doc = find(ws["documents"], doc_id)
        records.append({"id": doc_id, "title": doc["title"], "version": doc["version"], "text_sha256": doc["text_sha"],
                        **({"original_sha256": doc["file_sha"]} if doc.get("file") else {})}
                       if doc else {"id": doc_id, "removed": True})
    return {
        "records": records,
        "memo_sha256": sha((ws["draft"] or {}).get("text", "")) if handover["include_memo"] else None,
        "recipient": handover["recipient"], "purpose": handover["purpose"], "ends_on": handover["ends_on"],
    }


def handover_state(ws: dict, handover: dict, today: str | None = None) -> str:
    """revoked | ended | needs_consent | consent_cleared | needs_review | ready"""
    if handover["revoked_at"]:
        return "revoked"
    if handover["ends_on"] < (today or date.today().isoformat()):
        return "ended"
    consent = handover.get("consent")
    if not consent:
        return "needs_consent"
    if consent["manifest_sha"] != fingerprint(manifest(ws, handover)):
        return "consent_cleared"
    if handover["include_memo"] and not review_state(ws)["current"]:
        return "needs_review"
    return "ready"


# ── Case citations ───────────────────────────────────────────────────────────

def looked_up_well(c: dict) -> bool:
    """Nothing in the citation as written is known to be wrong or missing."""
    return (c["was"] if c["status"] == "chosen" else c["status"]) in ("match", "name_only", "number_only", "several")


def citation_items(ws: dict) -> list[dict]:
    return (ws.get("citations") or {}).get("items", [])


def citation_places(ws: dict, passages: dict[str, list[dict]] | None = None) -> list[tuple[dict, str, bool]]:
    """Where cases may be cited: the memorandum, the authorities and, if their text
    is given, the documents. A judgment in the file cites many cases of its own, so
    it is left out."""
    out: list[tuple[dict, str, bool]] = [({"where": "memorandum"}, (ws["draft"] or {}).get("text", ""), True)]
    for a in ws["research"]["authorities"]:
        if a["kind"] != "statute":
            out.append(({"where": "authority", "id": a["id"], "quote": a["quote"].strip()}, a["citation"], True))
    for d in ws["documents"]:
        if d["included"] and d["kind"] != "judgment":
            for p in (passages or {}).get(d["id"], []):
                out.append(({"where": "document", "id": d["id"], "page": p["page"], "passage": p["n"]}, p["text"], False))
    return out


def own_names(ws: dict, title: str) -> list[str]:
    return [title, ws["instructions"].get("client") or "", ws["instructions"].get("opponent") or ""]


def citation_sources(ws: dict) -> dict[str, str]:
    return {
        "own": fingerprint([(ws["draft"] or {}).get("text", ""),
                            [[a["id"], a["kind"], a["citation"], a["quote"]] for a in ws["research"]["authorities"]]]),
        "documents": fingerprint([[d["id"], d["kind"], d["text_sha"]] for d in ws["documents"] if d["included"]]),
    }


def citation_sha(c: dict) -> str:
    return fingerprint([c["name"], [r["key"] for r in c["refs"]], c["status"], (c["case"] or {}).get("id"),
                        [[q["text"], q["result"]] for q in c["quotes"]]])


def citation_state(c: dict) -> str:
    """open | verified | rejected | recheck"""
    check = c.get("check")
    if not check:
        return "open"
    return check["decision"] if check["sha"] == citation_sha(c) else "recheck"


def must_verify(c: dict) -> bool:
    """The advocate's own citations. One that is only in a document may be the other side's."""
    return any(p["where"] != "document" for p in c["places"])


def citations_summary(ws: dict) -> dict:
    held = ws.get("citations")
    now_, then = citation_sources(ws), (held or {}).get("sources", {})
    own_changed = now_["own"] != then.get("own")
    if own_changed:
        found, _ = cites.gather(citation_places(ws), (held or {}).get("own_names") or own_names(ws, ""))
        # Nothing cited then and nothing cited now: there is nothing to check.
        own_changed = bool(found) or any(must_verify(c) for c in citation_items(ws))
    return {"run_needed": own_changed, "documents_changed": now_["documents"] != then.get("documents")}


# ── Readiness ────────────────────────────────────────────────────────────────

def review_state(ws: dict) -> dict:
    review = ws["review"]
    if not review:
        return {"current": False, "changed": []}
    changed = changed_parts(review["parts"], parts(ws))
    return {"current": not changed, "changed": changed}


def draft_state(ws: dict) -> dict:
    draft = ws["draft"]
    if not draft:
        return {"stale": False, "changed": [], "unmatched": [], "blanks": []}
    current = parts(ws)
    changed = changed_parts({k: v for k, v in draft["built_from"].items() if k not in _NOT_IN_DRAFT}, current)
    known = " \n".join(
        [f["quote"] or f["text"] for f in _live_facts(ws)] + [f["text"] for f in _live_facts(ws)]
        + [str(ws["instructions"].get(k) or "") for k in ("story", "objective", "incident_date", "transaction_date", "assessment_date")]
        + [f"{a['citation']} {a['proposition']} {a['note']}" for a in ws["research"]["authorities"]]
        + [ws["research"]["scope_note"], ws["research"]["gaps_note"]] + [i["text"] for i in ws["research"]["issues"]]
        + [p["reason"] for h in ws["positions"].values() for p in h]
        + [f"{d['title']} {d['exclude_reason'] or ''}" for d in ws["documents"]])
    return {
        "stale": bool(changed), "changed": changed,
        "unmatched": missing_from_source(draft["text"], known),
        "blanks": list(dict.fromkeys(_BRACKET.findall(draft["text"])))[:10],
    }


def blockers(ws: dict) -> list[dict]:
    """What stops a second advocate from recording a review, stage by stage."""
    out: list[dict] = []

    def add(stage: str, text: str) -> None:
        out.append({"stage": stage, "text": text})

    ins = ws["instructions"]
    for key, label in (("client", "the client's name"), ("role", "who you act for"), ("story", "what the client says happened"),
                       ("objective", "what the client wants"), ("state", "the state"), ("assessment_date", "the date of this assessment")):
        if not str(ins.get(key) or "").strip():
            add("instructions", f"Add {label}.")
    if not ins.get("acknowledged"):
        add("instructions", "Confirm that these are the client's instructions.")

    included = [d for d in ws["documents"] if d["included"]]
    if not any(d["status"] != "unreadable" for d in included):
        add("documents", "Add at least one document that can be read.")
    for d in ws["documents"]:
        if not d["included"] and not (d["exclude_reason"] or "").strip():
            add("documents", f"Say why “{d['title']}” is left out.")
        elif d["included"] and d.get("to_scan"):
            add("documents", f"Let DHARA finish reading “{d['title']}”.")
        elif d["included"] and d["status"] == "unreadable":
            add("documents", f"“{d['title']}” has no text. Describe what it shows, type its text, or leave it out with a reason.")
        elif d["included"] and not acknowledged(d):
            add("documents", f"Read the text of “{d['title']}” and confirm it.")

    states = {f["id"]: fact_state(ws, f) for f in ws["facts"]}
    if "checked" not in states.values():
        add("facts", "Check at least one fact against a document.")
    waiting = [s for s in states.values() if s in ("unchecked", "mismatch", "source_changed")]
    if waiting:
        add("facts", f"{len(waiting)} fact{'s' if len(waiting) > 1 else ''} still to be checked against the source.")

    research = ws["research"]
    if not research["issues"]:
        add("research", "Write at least one legal issue.")
    if not research["scope_note"].strip():
        add("research", "Say what was searched and what was not.")

    draft, ds = ws["draft"], draft_state(ws)
    if not draft or len(draft["text"].strip()) < 300:
        add("draft", "Build the memorandum.")
    elif ds["stale"]:
        add("draft", f"Build the memorandum again. Since it was built, {_join(ds['changed'])} changed.")
    if draft and not ds["stale"]:
        mine = [c for c in citation_items(ws) if must_verify(c)]
        waiting_cites = [c for c in mine if citation_state(c) in ("open", "recheck")]
        if citations_summary(ws)["run_needed"]:
            add("draft", "Check the case citations.")
        elif waiting_cites:
            n = len(waiting_cites)
            add("draft", f"{n} case citation{'s' if n > 1 else ''} still to be verified by an advocate.")
        for c in mine:
            if citation_state(c) == "rejected":
                add("draft", f"Take out “{citation_title(c)}”. It was marked as not to be relied on.")
    if ds["blanks"]:
        add("draft", f"Fill in the blanks: {', '.join(ds['blanks'][:3])}.")
    return out


def gaps(ws: dict) -> list[str]:
    """What stays unknown. These never block a review, and are printed in every export."""
    out: list[str] = []
    ins, research = ws["instructions"], ws["research"]
    if not ins.get("incident_date"):
        out.append("The incident date is not confirmed, so the law that applied on that date is not settled.")
    for c in conflicts(ws):
        p = c["position"]
        if not p:
            out.append(f"{c['topic']}: the records disagree and no working position is recorded.")
        elif not p["fact_id"]:
            out.append(f"{c['topic']}: the records disagree. Left open: {p['reason']}")
        else:
            out.append(f"{c['topic']}: the records disagree. The file works from one of them; the others are kept.")
    for d in ws["documents"]:
        if not d["included"]:
            out.append(f"Left out: {d['title']}. {d['exclude_reason'] or 'No reason given.'}")
        elif d["status"] == "partial":
            out.append(f"{d['title']}: page {', '.join(map(str, d['unread_pages'][:20]))} could not be read.")
        if d["included"] and d.get("weak_pages"):
            out.append(f"{d['title']}: page {', '.join(map(str, d['weak_pages'][:20]))} was hard to read from the scan and may have mistakes.")
    if not research["runs"]:
        out.append("DHARA's law library has not been searched for this matter.")
    failed = [r for r in research["runs"] if r["outcome"] == "error"]
    if failed:
        out.append(f"{len(failed)} law search{'es' if len(failed) > 1 else ''} failed. A failed search is not an empty result.")
    if any(r["outcome"] == "empty" for r in research["runs"]):
        out.append("Some searches found nothing in DHARA's library. That does not mean there is no law or remedy.")
    out.append("Reported Supreme Court judgments were searched. High Court, unreported and very recent judgments were not." if ws.get("judgment_searches")
               else "Court judgments were not searched. DHARA's law library holds Acts and sections only.")
    unchecked = [a for a in research["authorities"] if any(a["checks"][k] != "yes" for k in AUTHORITY_CHECKS)]
    if unchecked:
        out.append(f"{len(unchecked)} of {len(research['authorities'])} authorities are not fully checked.")
    if research["authorities"] and not any(a["stance"] == "against" for a in research["authorities"]):
        out.append("No authority against the client is recorded.")
    if citation_items(ws):
        out.append(f"Cases were compared with the list of reported Supreme Court judgments up to {nice_date(ws['citations']['list']['last_decided'])}. "
                   "The list does not show whether a case was later overruled.")
        others = [c for c in citation_items(ws) if not must_verify(c) and citation_state(c) != "verified"]
        if others:
            out.append(f"{len(others)} case citation{'s' if len(others) > 1 else ''} in the documents {'are' if len(others) > 1 else 'is'} not verified.")
    if research["gaps_note"].strip():
        out.append(research["gaps_note"].strip())
    unmatched = draft_state(ws)["unmatched"]
    if unmatched:
        out.append(f"In the draft but not in any source or instruction: {', '.join(unmatched[:8])}.")
    return out


def citation_title(c: dict) -> str:
    return ", ".join(x for x in [c["name"], *(r["text"] for r in c["refs"])] if x)[:300]


def _join(items: list[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} and {items[-1]}"


# ── The memorandum ───────────────────────────────────────────────────────────

def exhibit_labels(ws: dict) -> dict[str, str]:
    return {d["id"]: f"E{n:02d}" for n, d in enumerate(ws["documents"], 1)}


def build_memo(ws: dict, title: str) -> str:
    """A plain-text memorandum from the current file. "## " starts a heading."""
    ins, research, label = ws["instructions"], ws["research"], exhibit_labels(ws)

    def given(key: str, name: str) -> str:
        return str(ins.get(key) or "").strip() or f"[{name}]"

    def where(f: dict) -> str:
        return f"({label[f['doc_id']]}, page {f['page']}, paragraph {f['passage']})"

    lines = [
        "## 1. Matter and instructions",
        f"Matter: {title}",
        f"Client: {given('client', 'Client name')}, {given('role', 'Role of the client')}",
        f"Other side: {ins.get('opponent') or 'Not recorded'}",
        f"Court or forum: {ins.get('forum') or 'Not decided'}. State: {given('state', 'State')}",
        f"Objective: {given('objective', 'What the client wants')}",
        "", "## 2. Dates",
        f"Date of incident: {nice_date(ins.get('incident_date')) or 'Not confirmed'}",
        f"Date of the transaction: {nice_date(ins.get('transaction_date')) or 'Not recorded'}",
        f"Date of this assessment: {nice_date(ins.get('assessment_date')) or '[Assessment date]'}",
        "", "## 3. The client's account",
        "This is what the client says. It has not been proved.",
        given("story", "What the client says happened"),
    ]
    live = _live_facts(ws)
    lines += [f"- {f['text']}" for f in live if not f["doc_id"]]
    lines += ["", "## 4. Facts checked against the documents"]
    checked = [f for f in live if fact_state(ws, f) == "checked"]
    lines += [f"- {f['text']} {where(f)}" for f in checked] or ["None yet."]
    waiting = [f for f in live if fact_state(ws, f) in ("unchecked", "mismatch", "source_changed")]
    if waiting:
        lines += ["", "Not yet checked:"] + [f"- {f['text']}" for f in waiting]
    if clashes := conflicts(ws):
        lines += ["", "## 5. Records that disagree"]
        for c in clashes:
            lines.append(f"{c['topic']}:")
            for f in live:
                if f["id"] in c["fact_ids"]:
                    lines.append(f"- {f['text']} {where(f) if f['doc_id'] else '(client)'}")
            p = c["position"]
            chosen = find(ws["facts"], p["fact_id"]) if p and p["fact_id"] else None
            lines.append(f"Working position: {chosen['text']} Reason: {p['reason']}" if chosen
                         else f"Left open. Reason: {p['reason']}" if p else "No working position is recorded.")
    else:
        lines += ["", "## 5. Records that disagree", "None found among the recorded facts."]
    rows = chronology(ws)
    lines += ["", "## 6. Chronology"]
    lines += [f"- {nice_date(r['date'])}: {r['text']}{' (disputed)' if r['disputed'] else ''}" for r in rows] or ["No dated facts."]
    lines += ["", "## 7. Issues"] + ([f"- {i['text']}" for i in research["issues"]] or ["[Legal issue]"])
    lines += ["", "## 8. Law and authorities", "Each source is listed with the checks an advocate has made."]
    for a in research["authorities"]:
        lines.append(f"- {a['citation']} ({'against the client' if a['stance'] == 'against' else 'for the client'}): {a['proposition']}")
        lines.append("  " + "; ".join(f"{name.lower()}: {_CHECK_WORDS[a['checks'][k]]}" for k, name in AUTHORITY_CHECKS.items()) + ".")
        if a.get("date_warning"):
            lines.append(f"  {a['date_warning']}")
    if not research["authorities"]:
        lines.append("No authority is recorded.")
    lines += ["", "## 9. What was searched", research["scope_note"].strip() or "[What was searched and what was not]"]
    lines += ["", "## 10. What is still unknown"] + [f"- {g}" for g in gaps({**ws, "draft": None, "citations": None})]
    lines += ["", "## 11. Documents used"]
    lines += [f"- {label[d['id']]}: {d['title']} (version {d['version']}, {d['pages_read']} of {d['pages_total']} pages read)"
              for d in ws["documents"] if d["included"]] or ["None."]
    return "\n".join(lines)


_CHECK_WORDS = {"yes": "yes", "no": "no", "not_checked": "not checked"}


# ── What the app sees ────────────────────────────────────────────────────────

def view(ws: dict, matter: dict, user_id: str) -> dict:
    block, ds, rs = blockers(ws), draft_state(ws), review_state(ws)
    blocked = {b["stage"] for b in block}
    done = {key: key not in blocked for key, _ in STAGES if key != "review"} | {"review": rs["current"] and not block}
    next_stage = next((key for key, _ in STAGES if not done[key]), None)
    owner = ws["owner_id"] == user_id
    return {
        "id": ws["matter_id"], "title": matter["title"], "client_ref": matter.get("client_ref"),
        "rev": ws["rev"], "is_owner": owner, "updated_at": ws["updated_at"],
        "reviewers": [{"user_id": r["user_id"], "name": r["name"]} for r in ws["reviewers"]],
        "stages": [{"key": key, "title": title, "done": done[key], "next": key == next_stage,
                    "blockers": [b["text"] for b in block if b["stage"] == key]} for key, title in STAGES],
        "gaps": gaps(ws),
        "instructions": ws["instructions"],
        "documents": [{**{k: v for k, v in d.items() if k not in ("ack", "passages_id", "file")}, "acknowledged": acknowledged(d),
                       "to_scan": d.get("to_scan", []), "scanned_pages": d.get("scanned_pages", []), "weak_pages": d.get("weak_pages", []),
                       "section": d.get("section"), "file": {k: d["file"][k] for k in ("name", "type")} if d.get("file") else None,
                       "label": lab} for d, lab in zip(ws["documents"], exhibit_labels(ws).values())],
        "facts": [{**{k: v for k, v in f.items() if k != "check"}, "state": fact_state(ws, f),
                   "missing": missing_from_source(f["text"], f["quote"]) if f["doc_id"] else [],
                   "checked_by": f["check"]["by_name"] if f.get("check") else None} for f in ws["facts"]],
        "conflicts": conflicts(ws),
        "chronology": chronology(ws),
        "research": ws["research"],
        "draft": None if not ws["draft"] else {
            "text": ws["draft"]["text"], "built_at": ws["draft"]["built_at"], "edited_at": ws["draft"]["edited_at"],
            "previous": ws["draft"]["previous"], **ds},
        "citations": {
            "at": (ws.get("citations") or {}).get("at"), "list": (ws.get("citations") or {}).get("list"),
            "more": (ws.get("citations") or {}).get("more", False), **citations_summary(ws),
            "items": [{**{k: v for k, v in c.items() if k not in ("check", "dropped", "refs")}, "title": citation_title(c),
                       "state": citation_state(c), "looked_up_well": looked_up_well(c), "must_verify": must_verify(c),
                       "check": {k: v for k, v in c["check"].items() if k not in ("sha", "by")} if c.get("check") else None}
                      for c in citation_items(ws)]},
        "review": None if not ws["review"] else {
            "by_name": ws["review"]["by_name"], "at": ws["review"]["at"], "note": ws["review"]["note"], **rs},
        "orders": [{**{k: v for k, v in o.items() if k != "task"},
                    "task": None if not o.get("task") else {**{k: v for k, v in o["task"].items() if k != "sha"},
                                                            "state": task_state(ws, o)}} for o in ws["orders"]],
        "hearings": sorted(ws["hearings"], key=lambda h: h["date"]),
        "contracts": [{**{k: v for k, v in c.items() if k not in ("run_sha", "review")},
                       **{k: v for k, v in contract_state(ws, c).items() if k != "review_sha"},
                       "reviewed_by": c["review"]["by_name"] if c.get("review") else None}
                      for c in ws["contracts"].values()],
        "annotations": [{**a, "stale": a["doc_version"] != (find(ws["documents"], a["doc_id"]) or {}).get("version")}
                        for a in ws["annotations"]],
        "handovers": [{**{k: v for k, v in h.items() if k != "consent"}, "state": handover_state(ws, h),
                       "consent": {k: h["consent"][k] for k in ("by_name", "how", "at")} if h.get("consent") else None}
                      for h in ws["handovers"]],
    }
