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
        self.files: dict[str, bytes] = {}  # what is in file storage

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
    monkeypatch.setattr(r, "_one_scan", asyncio.Semaphore(1))
    stored: dict[str, bytes] = {}

    async def put(path, data, content_type):
        stored[path] = data

    async def get(path):
        return stored[path], "application/octet-stream"

    async def erase(path):
        stored.pop(path, None)
    monkeypatch.setattr(r, "put_raw_bytes", put)
    monkeypatch.setattr(r, "get_raw_bytes", get)
    monkeypatch.setattr(r, "delete_raw_object_strict", erase)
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
                studio = Studio(c, db)
                studio.files = stored
                await test(studio)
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
        assert manifest["ready_for_filing"] is False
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


# ── Attached files, photos and scans ─────────────────────────────────────────

def _photo(text: str, fmt="PNG", rotate=0) -> bytes:
    from pathlib import Path

    from PIL import Image, ImageDraw, ImageFont
    font = next((f for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", *map(str, Path(".").glob("**/Hind-Regular.ttf")))
                 if Path(f).exists()), None)
    if not font:
        pytest.skip("no font to draw with")
    im = Image.new("RGB", (1500, 700), "white")
    ImageDraw.Draw(im).multiline_text((80, 80), text, fill="black", font=ImageFont.truetype(font, 44), spacing=30)
    out = io.BytesIO()
    im.rotate(rotate, expand=True).save(out, fmt)
    return out.getvalue()


async def _attach(s, name, data, status=201, **form):
    return await s.m("POST", "/documents", status=status, files={"file": (name, data)}, data=form)


def test_scan_is_read_page_by_page_and_must_be_confirmed(run, monkeypatch):
    from advocate_studio import ocr
    pages = {1: ("Paid Rs. 5,000 on 3 March 2026.", False), 2: ("Second page, faint.", True), 3: (None, False)}
    monkeypatch.setattr(ocr, "available", lambda lang="en": lang != "ur")
    monkeypatch.setattr(ocr, "read_some", lambda data, todo, lang: {todo[0]: pages[todo[0]]})

    async def t(s):
        await s.call("POST", "/matters", status=201, json={"title": "Scan"})
        await _attach(s, "scan.pdf", _photo("Page", "PDF"))
        d = s.view["documents"][0]
        assert (d["status"], d["to_scan"], d["file"]["type"]) == ("unreadable", [1], "application/pdf") and "path" not in d["file"]
        await s.db.st_workspaces.update_one({}, {"$set": {"documents.0.to_scan": [1, 2, 3], "documents.0.unread_pages": [1, 2, 3], "documents.0.pages_total": 3}})
        assert "Let DHARA finish reading" in " ".join((await s.m("GET", ""))["stages"][1]["blockers"])
        path = f"/documents/{d['id']}"
        await s.m("POST", f"{path}/read", json={})
        await s.m("POST", "/facts", status=201, json={"text": "Rs. 5,000 was paid on 3 March 2026.", "doc_id": d["id"], "passage": 1})
        await s.m("POST", f"{path}/read", json={})
        await s.m("POST", f"{path}/read", json={})
        d = s.view["documents"][0]
        assert (d["status"], d["version"], d["to_scan"], d["scanned_pages"], d["weak_pages"], d["unread_pages"]) == ("partial", 1, [], [1, 2], [2], [3])
        assert not d["acknowledged"] and s.view["facts"][0]["state"] == "unchecked"
        assert any("hard to read" in g for g in s.view["gaps"])
        await s.m("POST", f"{path}/read", status=409, json={})
        await s.m("POST", f"{path}/read", status=503, json={"again": True, "lang": "ur"})
        await s.m("POST", f"{path}/read", json={"again": True, "lang": "hi"})
        assert s.view["documents"][0]["version"] == 2
        assert await s.db.st_passages.count_documents({}) == 1  # nothing left behind by the steps
        await s.call("POST", f"/matters/{s.view['id']}{path}/read", who="stranger", status=404, json={})
    run(t)


def test_photo_and_recording_are_kept_described_and_erased(run, monkeypatch):
    from advocate_studio import ocr
    monkeypatch.setattr(ocr, "available", lambda lang="en": False)

    async def t(s):
        await prepare(s)
        await _attach(s, "call.mp3", b"ID3 sound", kind="evidence", section="facts")
        d = s.doc("call.mp3")
        assert (d["status"], d["section"], d["to_scan"]) == ("unreadable", "facts", [])
        assert "Describe what it shows" in " ".join(s.stage("documents")["blockers"])
        await s.m("PUT", f"/documents/{d['id']}/text", json={"text": "Caller asks for Rs. 900."})
        got = await s.m("GET", f"/documents/{d['id']}/passages")
        assert got["passages"][0]["text"] == "Described by the advocate: Caller asks for Rs. 900."
        assert s.doc("call.mp3")["file"]["name"] == "call.mp3"  # describing it keeps the recording

        r = await s.client.get(f"/api/studio/matters/{s.view['id']}/documents/{d['id']}/file", headers={"X-User": "owner"})
        assert r.content == b"ID3 sound" and r.headers["content-disposition"].startswith("attachment")
        r = await s.client.get(f"/api/studio/matters/{s.view['id']}/documents/{d['id']}/file", headers={"X-User": "stranger"})
        assert r.status_code == 404
        await _attach(s, "run.exe", b"MZ", status=400)

        body = {"doc_ids": [d["id"]], "recipient": "Mediator", "purpose": "Talks", "ends_on": date.today().isoformat()}
        await s.m("POST", "/handovers", status=201, json=body)
        h = s.view["handovers"][0]["id"]
        await s.m("POST", f"/handovers/{h}/consent", json={"by_name": "Client", "how": "in_writing"})
        z = zipfile.ZipFile(io.BytesIO(await s.m("GET", f"/handovers/{h}/download")))
        original = next(n for n in z.namelist() if n.startswith("originals/"))
        assert z.read(original) == b"ID3 sound" and original.endswith("call.mp3")
        assert json.loads(z.read("manifest.json"))["records"][0]["original_sha256"] == hashlib.sha256(b"ID3 sound").hexdigest()

        before = len(s.files)
        await _attach(s, "call2.mp3", b"ID3 other", replaces=d["id"])
        assert len(s.files) == before and b"ID3 sound" not in s.files.values()
        await s.m("DELETE", f"/documents/{d['id']}")
        assert len(s.files) == before - 1
        await s.m("DELETE", "")
        assert not s.files and not await s.db.st_trash.count_documents({})
    run(t)


def test_a_file_that_cannot_be_erased_now_is_erased_later(run, monkeypatch):
    import api.advocate_studio_router as r

    async def t(s):
        await s.call("POST", "/matters", status=201, json={"title": "A"})
        await _attach(s, "a.txt", b"Some words here")
        good = r.delete_raw_object_strict

        async def down(path):
            raise OSError
        monkeypatch.setattr(r, "delete_raw_object_strict", down)
        await s.m("DELETE", f"/documents/{s.view['documents'][0]['id']}")
        assert len(s.files) == 1 and await s.db.st_trash.count_documents({}) == 1
        monkeypatch.setattr(r, "delete_raw_object_strict", good)
        await s.m("DELETE", "")
        assert not s.files and not await s.db.st_trash.count_documents({})
    run(t)


def test_text_is_still_kept_when_file_storage_is_down(run, monkeypatch):
    import api.advocate_studio_router as r

    async def down(*a):
        raise OSError
    monkeypatch.setattr(r, "put_raw_bytes", down)

    async def t(s):
        await s.call("POST", "/matters", status=201, json={"title": "A"})
        await _attach(s, "a.txt", b"Some words here")
        assert s.view["documents"][0]["status"] == "read" and s.view["documents"][0]["file"] is None
        await _attach(s, "call.mp3", b"ID3", status=503)
        assert len(s.view["documents"]) == 1
    run(t)


def test_a_word_that_cannot_be_read_is_marked_and_not_dropped():
    from advocate_studio.ocr import _words
    row = lambda line, sure, word: "\t".join(["5", "1", "1", "1", str(line), "1", "0", "0", "9", "9", str(sure), word])
    tsv = "\n".join(["head", row(1, 96, "Due"), row(1, 4, "45"), row(1, 95, "November"), row(2, 3, "xq")])
    assert _words(tsv) == ("Due [unclear] November", True)
    assert _words("\n".join(["head", row(1, 96, "Due"), row(1, 95, "today")])) == ("Due today", False)
    assert _words("\n".join(["head", row(1, 96, "Rs."), row(1, 50, "4,80,000"), row(1, 96, "was paid")]))[1]  # an unsure amount


@pytest.mark.parametrize("fmt,rotate", [("PNG", 0), ("JPEG", 90), ("PDF", 0)])
def test_tesseract_reads_a_real_picture(fmt, rotate):
    from advocate_studio import ocr
    if not ocr.available("en"):
        pytest.skip("Tesseract is not installed")
    text = "Invoice INV-014\nAmount due Rs. 4,80,000\nPayment date 15 November 2026\nGoods were delivered in full\nSigned for Aster Traders"
    got, weak = ocr.read_page(_photo(text, fmt, rotate), 1, "en")
    assert "4,80,000" in got and "15 November 2026" in got and not weak
    assert ocr.read_page(b"not a picture", 1, "en") == (None, False)
