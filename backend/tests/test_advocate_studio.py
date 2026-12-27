"""Advocate Studio: one matter from instructions to a reviewed bundle, and the
rules that must hold on the server whatever the app does.

Runs on mongomock with the real router. No network, no AI, synthetic matter.
"""
import asyncio
import hashlib
import io
import json
import os
import re
import zipfile
from datetime import date, timedelta

import httpx
import pytest

mm = pytest.importorskip("mongomock_motor")
for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-studio",
                 EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
    os.environ.setdefault(k, v)

from fastapi import FastAPI, Header  # noqa: E402

from advocate_studio import playbook, reading  # noqa: E402

INVOICE = "Invoice register\n\nInvoice INV-014 records an amount of ₹4,80,000 and a payment date of 15 November 2026.\n\nGoods were delivered in full."
EMAIL = "Dear Sir,\n\nWe expected payment of Rs. 4.8 lakh by 18 November 2026.\n\nRegards, Aster"
PEOPLE = {
    "owner": ("Asha Rao", True), "reviewer": ("Ravi Menon", True), "stranger": ("Other Advocate", True),
    "pending": ("New Advocate", False), "citizen": ("Citizen", None),
}


class Studio:
    """One signed-in person at a time; remembers the revision like the app does."""

    def __init__(self, client, db):
        self.client, self.db, self.view = client, db, None

    async def call(self, method, path, who="owner", status=200, rev=None, **kw):
        headers = {"X-User": who}
        if method != "GET":
            headers["X-Studio-Rev"] = str(rev or (self.view or {}).get("rev", 1))
        r = await self.client.request(method, f"/api/studio{path}", headers=headers, **kw)
        assert r.status_code == status, f"{method} {path} -> {r.status_code}: {r.text[:300]}"
        if r.headers["content-type"].startswith("application/zip"):
            return r.content
        body = r.json()
        if r.status_code < 300 and isinstance(body, dict):
            seen = body.get("matter", body)
            if isinstance(seen, dict) and "rev" in seen:
                self.view = seen
        return body

    async def m(self, method, path, **kw):
        return await self.call(method, f"/matters/{self.view['id']}{path}", **kw)

    def doc(self, title):
        return next(d for d in self.view["documents"] if d["title"] == title)

    def stage(self, key):
        return next(s for s in self.view["stages"] if s["key"] == key)


@pytest.fixture()
def run(monkeypatch):
    import api.advocate_studio_router as r
    from dependencies import current_user

    db = mm.AsyncMongoMockClient()["dhara_qa_studio"]
    monkeypatch.setattr(r, "db", db)
    monkeypatch.setattr(r, "corpus_db", db)
    monkeypatch.setattr(r, "FEATURE_ON", True)
    app = FastAPI()
    app.include_router(r.router, prefix="/api")

    async def signed_in(x_user: str = Header(...)):
        return {"id": x_user, "name": PEOPLE[x_user][0], "email": f"{x_user}@example.com"}
    app.dependency_overrides[current_user] = signed_in

    def go(test):
        async def main():
            for uid, (name, verified) in PEOPLE.items():
                await db.users.insert_one({"id": uid, "name": name, "email": f"{uid}@example.com"})
                if verified is not None:
                    await db.advocate_profiles.insert_one({"user_id": uid, "verified": verified})
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
                await test(Studio(c, db))
        asyncio.run(main())
    return go


async def prepare(s):
    """The Aster sample, ready for a second advocate to review."""
    await s.call("POST", "/matters", status=201, json={"title": "Aster v. Meridian"})
    await s.m("PUT", "/instructions", json={
        "client": "Aster Components", "role": "Unpaid supplier", "opponent": "Meridian", "state": "Maharashtra",
        "story": "Goods were delivered and the invoice was not paid.", "objective": "Recover the invoice amount.",
        "assessment_date": "2026-12-26", "acknowledged": True})
    for title, text in (("Invoice", INVOICE), ("Email", EMAIL)):
        await s.m("POST", "/documents/text", status=201, json={"title": title, "text": text})
        await s.m("PATCH", f"/documents/{s.doc(title)['id']}", json={"acknowledged": True})
    await s.m("POST", "/facts", status=201, json={
        "text": "The invoice gives ₹4,80,000 due on 15 November 2026.", "doc_id": s.doc("Invoice")["id"], "passage": 2, "topic": "Due date"})
    await s.m("POST", "/facts", status=201, json={
        "text": "The email expects payment by 18 November 2026.", "doc_id": s.doc("Email")["id"], "passage": 2, "topic": "Due date"})
    for f in s.view["facts"]:
        await s.m("POST", f"/facts/{f['id']}/check")
    await s.m("PUT", "/research", json={"issues": ["Is the invoice amount recoverable?"], "scope_note": "Central Acts only."})
    await s.m("POST", "/draft/build")
    await s.m("POST", "/reviewers", json={"email": "REVIEWER@example.com"})


async def reviewed(s):
    await prepare(s)
    await s.m("POST", "/review", who="reviewer", json={"gaps_seen": True})
    assert s.view["review"]["current"]


# ── Reading ──────────────────────────────────────────────────────────────────

def test_dates_and_amounts_are_compared_by_value_not_spelling():
    assert reading.missing_from_source("₹4,80,000 on 15 November 2026", "Rs. 4.8 lakh due 15.11.2026") == []
    assert reading.missing_from_source("₹5,80,000 due 16/11/2026", INVOICE) == ["16 November 2026", "₹5,80,000"]
    assert reading.find_dates("31/02/2026 and the 3rd day of March, 2026") == ["2026-03-03"]


def test_unread_pages_are_counted_and_photos_stay_visible():
    out = reading.summarise(["Page one text.", None, "Page three text."])
    assert (out["status"], out["pages_read"], out["unread_pages"]) == ("partial", 2, [2])
    assert reading.read_file("scan.jpg", b"\xff\xd8\xff")["status"] == "unreadable"
    for name, data in (("x.exe", b"MZ"), ("x.pdf", b"%PDF-broken"), ("x.docx", b"PKbroken"), ("x.txt", b"")):
        with pytest.raises(reading.CannotRead):
            reading.read_file(name, data)


def test_missing_clause_is_never_claimed_on_a_part_read_contract():
    text = [{"n": 1, "page": 1, "text": "Payment is due within 45 days of the invoice."}]
    part = {f["id"]: f["result"] for f in playbook.run(text, "buyer", False)}
    whole = {f["id"]: f["result"] for f in playbook.run(text, "buyer", True)}
    assert part["payment"] == whole["payment"] == "found"
    assert part["liability"] == "cannot_say" and whole["liability"] == "missing"


# ── Access ───────────────────────────────────────────────────────────────────

def test_only_the_owner_and_reviewers_can_open_a_matter(run):
    async def t(s):
        await prepare(s)
        mid, doc = s.view["id"], s.doc("Invoice")["id"]
        for path in ("", "/history", "/suggestions/facts", "/suggestions/orders", f"/documents/{doc}/passages", "/export"):
            await s.call("GET", f"/matters/{mid}{path}", who="stranger", status=404)
        await s.m("POST", "/facts", who="stranger", status=404, json={"text": "Not yours"})
        await s.m("POST", "/review", who="stranger", status=404, json={"gaps_seen": True})
        await s.call("GET", "/matters", who="citizen", status=403)
        assert await s.call("GET", "/matters", who="stranger") == []
        assert (await s.call("GET", "/diary", who="stranger"))["items"] == []
        # A reviewer reads, and changes nothing.
        assert (await s.m("GET", "", who="reviewer"))["is_owner"] is False
        await s.m("POST", "/facts", who="reviewer", status=403, json={"text": "Slipped in"})
        await s.m("DELETE", "", who="reviewer", status=403)
        await s.m("DELETE", "/reviewers/reviewer")
        await s.m("GET", "", who="reviewer", status=404)
    run(t)


def test_unverified_advocate_can_prepare_but_not_export(run):
    async def t(s):
        await s.call("POST", "/matters", who="pending", status=201, json={"title": "Mine"})
        await s.m("POST", "/draft/build", who="pending")
        await s.m("GET", "/export", who="pending", status=403)
        await s.m("POST", "/reviewers", who="pending", status=403, json={"email": "reviewer@example.com"})
    run(t)


def test_switched_off_means_off(run, monkeypatch):
    import api.advocate_studio_router as r

    async def t(s):
        monkeypatch.setattr(r, "FEATURE_ON", False)
        await s.call("GET", "/matters", status=503)
    run(t)


# ── Facts and conflicts ──────────────────────────────────────────────────────

def test_a_figure_the_source_does_not_give_cannot_be_checked(run):
    async def t(s):
        await prepare(s)
        fact = s.view["facts"][0]
        body = {"text": "The invoice gives ₹5,80,000.", "doc_id": fact["doc_id"], "passage": 2, "topic": "Due date"}
        await s.m("PUT", f"/facts/{fact['id']}", json=body)
        assert s.view["facts"][0]["state"] == "mismatch"
        err = await s.m("POST", f"/facts/{fact['id']}/check", status=409)
        assert "₹5,80,000" in err["detail"]
        # Matching figures do not check a fact by themselves.
        await s.m("PUT", f"/facts/{fact['id']}", json={**body, "text": "The invoice gives ₹4,80,000."})
        assert s.view["facts"][0]["state"] == "unchecked"
    run(t)


def test_both_dates_are_kept_and_a_position_falls_when_its_basis_changes(run):
    async def t(s):
        await prepare(s)
        clash = s.view["conflicts"][0]
        assert clash["topic"] == "Due date" and clash["position"] is None
        assert [(r["date"], r["when"]) for r in s.view["chronology"]] == [("2026-11-15", "past"), ("2026-11-18", "past")]
        await s.m("POST", "/positions", json={"topic": "Due date", "fact_id": clash["fact_ids"][1], "reason": "Later written extension."})
        assert s.view["conflicts"][0]["position"]["fact_id"] == clash["fact_ids"][1]
        await s.m("PUT", "/instructions", json={**s.view["instructions"], "assessment_date": "2026-11-16"})
        assert s.view["conflicts"][0]["position"] is None and s.view["conflicts"][0]["withdrawn"]
        assert len(s.view["conflicts"][0]["history"]) == 1
        assert [r["when"] for r in s.view["chronology"]] == ["past", "future"]
    run(t)


# ── Review ───────────────────────────────────────────────────────────────────

def test_review_needs_a_second_advocate_and_a_ready_file(run):
    async def t(s):
        await prepare(s)
        await s.m("POST", "/review", status=403, json={"gaps_seen": True})
        await s.m("POST", "/review", who="reviewer", status=400, json={"gaps_seen": False})
        await s.m("PUT", "/draft", json={"text": s.view["draft"]["text"] + "\nPay by [date to be filled]."})
        err = await s.m("POST", "/review", who="reviewer", status=409, json={"gaps_seen": True})
        assert "[date to be filled]" in err["detail"]
    run(t)


CHANGES = {
    "one word of the draft": lambda s: s.m("PUT", "/draft", json={"text": s.view["draft"]["text"] + " More."}),
    "instructions": lambda s: s.m("PUT", "/instructions", json={**s.view["instructions"], "state": "Tamil Nadu"}),
    "a same-length correction to a source": lambda s: s.m(
        "PUT", f"/documents/{s.doc('Invoice')['id']}/text", json={"text": INVOICE.replace("4,80,000", "5,80,000")}),
    "leaving out a document": lambda s: s.m(
        "PATCH", f"/documents/{s.doc('Email')['id']}", json={"included": False, "exclude_reason": "Not relevant"}),
    "a new fact": lambda s: s.m("POST", "/facts", status=201, json={"text": "The client called on 1 December 2026."}),
    "research": lambda s: s.m("PUT", "/research", json={"issues": ["Another issue"], "scope_note": "x"}),
}


@pytest.mark.parametrize("change", CHANGES)
def test_any_change_ends_the_review(run, change):
    async def t(s):
        await reviewed(s)
        await CHANGES[change](s)
        assert s.view["review"]["current"] is False and s.view["review"]["changed"]
        if change == "one word of the draft":
            with zipfile.ZipFile(io.BytesIO(await s.m("GET", "/export"))) as z:
                assert json.loads(z.read("manifest.json"))["internal_review"] == "not_reviewed"
        else:  # the memorandum no longer matches the file
            await s.m("GET", "/export", status=409)
    run(t)


def test_corrected_source_unchecks_its_facts_but_not_the_others(run):
    async def t(s):
        await reviewed(s)
        await CHANGES["a same-length correction to a source"](s)
        assert [f["state"] for f in s.view["facts"]] == ["source_changed", "checked"]
        assert s.doc("Invoice")["acknowledged"] is False and s.doc("Email")["acknowledged"] is True
    run(t)


def test_stale_or_repeated_write_is_refused_and_changes_nothing(run):
    async def t(s):
        await prepare(s)
        rev, count = s.view["rev"], len(s.view["facts"])
        await s.m("POST", "/facts", status=201, rev=rev, json={"text": "Said once."})
        await s.m("POST", "/facts", status=409, rev=rev, json={"text": "Said once."})
        await s.m("POST", "/documents/text", status=409, rev=rev, json={"title": "Late", "text": "Late text"})
        assert len((await s.m("GET", ""))["facts"]) == count + 1
        assert await s.db.st_passages.count_documents({}) == 2  # the refused document left no text behind
    run(t)


# ── Export ───────────────────────────────────────────────────────────────────

def test_reviewed_bundle_matches_its_manifest_and_leaves_out_excluded_text(run):
    async def t(s):
        await prepare(s)
        await s.m("POST", "/documents/text", status=201, json={"title": "Private note", "text": "SECRET-MARKER on 1 January 2026."})
        await s.m("POST", "/facts", status=201, json={"text": "SECRET-MARKER on 1 January 2026.", "doc_id": s.doc("Private note")["id"], "passage": 1})
        await s.m("PATCH", f"/documents/{s.doc('Private note')['id']}", json={"included": False}, status=400)
        await s.m("PATCH", f"/documents/{s.doc('Private note')['id']}", json={"included": False, "exclude_reason": "Privileged"})
        await s.m("POST", "/draft/build")
        await s.m("POST", "/review", who="reviewer", json={"gaps_seen": True})
        with zipfile.ZipFile(io.BytesIO(await s.m("GET", "/export"))) as z:
            files = {n: z.read(n) for n in z.namelist()}
        manifest = json.loads(files["manifest.json"])
        assert manifest["internal_review"] == "reviewed_with_disclosed_gaps" and manifest["reviewer"] == "Ravi Menon"
        assert manifest["ready_for_filing"] is manifest["originals_included"] is False
        for f in manifest["files"]:
            assert hashlib.sha256(files[f["name"]]).hexdigest() == f["sha256"]
        assert {f["name"] for f in manifest["files"]} == set(files) - {"manifest.json"}

        from docx import Document
        from pypdf import PdfReader
        word = "\n".join(p.text for p in Document(io.BytesIO(files["01_Matter_Memorandum.docx"])).paragraphs)
        pdf = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(files["02_Matter_Memorandum.pdf"])).pages)
        for text in (word, pdf):
            assert "₹4,80,000" in text and "15 November 2026" in text and "18 November 2026" in text
        everything = word + pdf + "".join(b.decode("utf-8", "ignore") for n, b in files.items() if not n.endswith((".docx", ".pdf")))
        assert "SECRET-MARKER" not in everything
        assert "Privileged" in everything  # but the export says that something was left out, and why
    run(t)


def test_rebuilding_keeps_the_edited_draft(run):
    async def t(s):
        await prepare(s)
        await s.m("PUT", "/draft", json={"text": "My careful wording."})
        await s.m("POST", "/draft/build")
        assert s.view["draft"]["previous"] == "My careful wording."
    run(t)


# ── Research ─────────────────────────────────────────────────────────────────

def test_search_outcomes_are_kept_apart_and_dates_are_compared(run, monkeypatch):
    import corpus_db

    async def t(s):
        await prepare(s)
        out = await s.m("POST", "/research/search", json={"query": "unpaid invoice"})
        assert out["run"]["outcome"] == "error"  # an empty library is not "no law found"

        await s.db.legal_sections.insert_one({"act_name": "x"})

        async def nothing(*a, **k):
            return []
        monkeypatch.setattr(corpus_db, "retrieve_db", nothing)
        assert (await s.m("POST", "/research/search", json={"query": "unpaid invoice"}))["run"]["outcome"] == "empty"
        assert any("does not mean there is no law" in g for g in s.view["gaps"])

        await s.m("POST", "/authorities", status=201, json={
            "citation": "BNS s. 318", "proposition": "Cheating", "act_name": "Bharatiya Nyaya Sanhita, 2023"})
        assert "not confirmed" in s.view["research"]["authorities"][0]["date_warning"]
        await s.m("PUT", "/instructions", json={**s.view["instructions"], "incident_date": "2024-06-01"})
        a = s.view["research"]["authorities"][0]
        assert "started on 1 July 2024" in a["date_warning"] and set(a["checks"].values()) == {"not_checked"}
    run(t)


def test_a_named_section_comes_first_and_other_states_stay_out(run, monkeypatch):
    import corpus_db

    def hit(act, number, place, text="Text"):
        return corpus_db._shape({"act_name": act, "section_number": number, "jurisdiction": place, "section_text": text}, 1.0, None)

    async def t(s):
        await prepare(s)
        await s.m("PUT", "/instructions", json={**s.view["instructions"], "state": "Karnataka"})
        for act in ("The Sale of Goods (Amendment) Act, 1963", "The Sale of Goods Act, 1930"):
            await s.db.legal_sections.insert_one({"act_name": act, "section_number": "55", "jurisdiction": "CENTRAL", "section_text": "Suit for price"})

        async def loose(*a, **k):
            return [hit("J&K Excise Act", "55", "Jammu and Kashmir"), hit("The Sale of Goods Act, 1930", "55", "CENTRAL"),
                    hit("The Information Technology Act, 2000", "66A", "CENTRAL", None)]
        monkeypatch.setattr(corpus_db, "retrieve_db", loose)
        got = (await s.m("POST", "/research/search", json={"query": "Section 55 Sale of Goods Act"}))["results"]
        assert [(r["act_name"], r["section"]) for r in got] == [
            ("The Sale of Goods Act, 1930", "55"), ("The Sale of Goods (Amendment) Act, 1963", "55"), ("The Information Technology Act, 2000", "66A")]
        assert got[-1]["text"] == ""  # a warning can exist for a section whose text the library does not hold
    run(t)


# ── Orders, contracts, handover ──────────────────────────────────────────────

def test_order_becomes_a_task_only_when_confirmed_and_falls_when_the_order_changes(run):
    async def t(s):
        await prepare(s)
        order = "ORDER\n\nThe respondent shall file a reply within 14 days of receipt."
        await s.m("POST", "/documents/text", status=201, json={"title": "Order", "kind": "order", "text": order})
        found = (await s.m("GET", "/suggestions/orders"))[0]
        assert (found["party"], found["interval"], found["trigger"]) == ("respondent", "14 days", "receipt")
        await s.m("POST", "/orders", status=201, json={k: found[k] for k in ("doc_id", "passage", "text", "interval", "party")})
        oid, today = s.view["orders"][0]["id"], date.today()
        task = {"party": "Respondent", "title": "Prepare reply", "owner": "Asha", "received_date": today.isoformat(),
                "task_date": (today + timedelta(days=5)).isoformat()}
        await s.m("POST", f"/orders/{oid}/task", status=400, json={**task, "task_date": (today - timedelta(days=1)).isoformat()})
        await s.m("POST", f"/orders/{oid}/task", status=400, json={**task, "received_date": (today + timedelta(days=3)).isoformat()})
        await s.m("POST", f"/orders/{oid}/task", json=task)
        assert s.view["orders"][0]["task"]["legal_deadline"] is None
        assert (await s.call("GET", "/diary"))["items"][0]["state"] == "confirmed"
        await s.m("PUT", f"/documents/{s.doc('Order')['id']}/text", json={"text": order.replace("14", "10")})
        assert (await s.call("GET", "/diary"))["items"][0]["state"] == "reconfirm"
    run(t)


def test_contract_decisions_and_review_depend_on_text_side_and_state(run):
    async def t(s):
        await prepare(s)
        await s.m("POST", "/documents/text", status=201, json={"title": "Supply", "kind": "contract", "text": "1. Payment is due within 45 days of invoice."})
        doc = s.doc("Supply")["id"]
        await s.m("POST", f"/contracts/{doc}/run", json={"party": "supplier"})
        supplier = s.view["contracts"][0]["findings"]
        await s.m("POST", f"/contracts/{doc}/findings/liability", status=409, json={"action": "accept"})
        await s.m("POST", f"/contracts/{doc}/run", json={"party": "buyer", "schedules_read": True})
        assert supplier[0]["proposal"] != s.view["contracts"][0]["findings"][0]["proposal"]
        await s.m("POST", f"/contracts/{doc}/findings/payment", status=400, json={"action": "reject"})
        await s.m("POST", f"/contracts/{doc}/review", status=409)
        for f in s.view["contracts"][0]["findings"]:
            await s.m("POST", f"/contracts/{doc}/findings/{f['id']}", json={"action": "accept"})
        await s.m("POST", f"/contracts/{doc}/review")
        assert s.view["contracts"][0]["reviewed"]
        await s.m("PUT", "/instructions", json={**s.view["instructions"], "state": "Kerala"})
        assert s.view["contracts"][0]["stale"] and not s.view["contracts"][0]["reviewed"]
    run(t)


def test_handover_consent_covers_exactly_what_was_agreed(run):
    async def t(s):
        await prepare(s)
        body = {"doc_ids": [s.doc("Invoice")["id"]], "recipient": "Mediator", "purpose": "Mediation",
                "ends_on": (date.today() + timedelta(days=7)).isoformat()}
        await s.m("POST", "/handovers", status=201, json=body)
        hid = s.view["handovers"][0]["id"]
        consent = {"by_name": "Aster director", "how": "in_writing"}
        await s.m("GET", f"/handovers/{hid}/download", status=409)
        await s.m("POST", f"/handovers/{hid}/consent", json=consent)
        with zipfile.ZipFile(io.BytesIO(await s.m("GET", f"/handovers/{hid}/download"))) as z:
            assert sorted(z.namelist()) == ["E01_EXTRACT.txt", "manifest.json"]
        await s.m("GET", f"/handovers/{hid}/download", who="reviewer", status=403)
        # New records, or new text in an agreed record: the old consent does not cover it.
        await s.m("PUT", f"/handovers/{hid}", json={**body, "doc_ids": [d["id"] for d in s.view["documents"]]})
        assert s.view["handovers"][0]["state"] == "consent_cleared"
        await s.m("PUT", f"/handovers/{hid}", json=body)
        assert s.view["handovers"][0]["state"] == "ready"
        await CHANGES["a same-length correction to a source"](s)
        assert s.view["handovers"][0]["state"] == "consent_cleared"
        await s.m("POST", f"/handovers/{hid}/consent", json=consent)
        await s.m("POST", f"/handovers/{hid}/revoke")
        await s.m("GET", f"/handovers/{hid}/download", status=409)
    run(t)


def test_notes_stay_with_their_paragraph(run):
    async def t(s):
        await prepare(s)
        await s.m("POST", "/documents/text", status=201, json={"title": "J", "kind": "judgment", "text": "One.\n\nTwo.\n\nThree."})
        doc = s.doc("J")["id"]
        for n in (2, 3):
            await s.m("PUT", "/annotations", json={"doc_id": doc, "passage": n, "label": "holding", "note": f"n{n}"})
        await s.m("PUT", f"/documents/{doc}/text", json={"text": "Zero.\n\nOne.\n\nTwo.\n\nChanged."})
        assert [(a["quote"], a["passage"], a["stale"]) for a in s.view["annotations"]] == [("Two.", 3, False), ("Three.", 3, True)]
    run(t)


# ── Deletion ─────────────────────────────────────────────────────────────────

def test_deleting_the_file_removes_every_trace_of_it(run):
    async def t(s):
        await prepare(s)
        mid = s.view["id"]
        await s.m("DELETE", "")
        for name in ("st_workspaces", "st_passages", "st_audit"):
            assert await s.db[name].count_documents({"matter_id": mid}) == 0
        await s.call("GET", f"/matters/{mid}", status=404)
    run(t)


def test_every_state_in_the_app_is_a_state_in_the_law_library():
    from pathlib import Path

    from api.advocate_studio_router import _plain_state
    from corpus_db import STATE_CODE_TO_JURISDICTION

    source = (Path(__file__).parents[2] / "frontend/src/indianStates.ts").read_text(encoding="utf-8")
    names = re.findall(r"code: '..', name: '([^']+)'", source)
    assert len(names) == 36
    assert {_plain_state(n) for n in names} == {n.lower() for n in STATE_CODE_TO_JURISDICTION.values()}
