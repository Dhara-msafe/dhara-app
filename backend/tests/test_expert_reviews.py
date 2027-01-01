"""Expert reviews: who sees what and when, who can sign, and what the signed file holds.

Runs on mongomock with the real router. No network, no AI, invented people.
"""
import io
import os

import httpx
import pytest

mm = pytest.importorskip("mongomock_motor")
for k, v in dict(MONGO_URL="mongodb://localhost:1", JWT_SECRET="test-secret-reviews", EMERGENT_LLM_KEY="dummy", OUTBOUND_MODE="simulate").items():
    os.environ.setdefault(k, v)

from fastapi import FastAPI, Header  # noqa: E402

from expert_review import checklist, logic, rules  # noqa: E402

CONTRACT = """Services Agreement between Aster Tools Pvt Ltd and Northern Retail Pvt Ltd.

Invoices are payable net 90.

The Supplier shall indemnify the Customer against all losses.

The Supplier's liability under this Agreement is unlimited.

This Agreement renews automatically for successive 3-year terms.

This Agreement is governed by the laws of India. Either party may terminate for breach. Each party keeps information confidential."""
CASH = {"opening": 1820000, "start": "2027-01-04", "assumptions": "Customers pay after 45 days", "lines": {
    "receipts": [960000] * 13, "other": [0] * 13, "payroll": [710000] * 13, "rent": [180000] * 13, "suppliers": [200000] * 13}}
KEY = {"X-Admin-Key": "test-admin-key"}


class World:
    def __init__(self, client, db, stored):
        self.client, self.db, self.stored = client, db, stored

    async def __call__(self, who, method, path, status=200, rev=None, headers=None, **kw):
        head = {"X-User": who, **({"X-Review-Rev": str(rev)} if rev else {}), **(headers or {})}
        r = await self.client.request(method, "/api" + path, headers=head, **kw)
        assert r.status_code == status, f"{method} {path} -> {r.status_code}: {r.text[:300]}"
        return r.json() if "json" in r.headers["content-type"] else r.content

    async def expert(self, who="advocate", kind="legal", **kw):
        body = {"name": "Test Advocate", "kind": kind, "title": "Advocate", "since": 2006} | kw
        code = (await self(who, "PUT", "/experts/me", json=body))["expert"]["code"]
        await self(who, "POST", f"/admin/experts/{who}", headers=KEY, json={"ok": True, "note": "Checked in the test roll"})
        return code

    async def with_file(self, name="msa.txt", data=CONTRACT.encode(), kind="legal"):
        r = await self("client", "POST", "/expert-reviews", 201, json={"kind": kind, "title": "Customer MSA", "prepared_for": "Client, Operations",
                                                                       "party": "supplier" if kind == "legal" else None})
        return await self("client", "POST", f"/expert-reviews/{r['id']}/document", rev=r["rev"], files={"file": (name, data)})

    async def accepted(self, r, code, who="advocate"):
        r = await self("client", "POST", f"/expert-reviews/{r['id']}/send", rev=r["rev"], json={"code": code, "consent": True})
        return await self(who, "POST", f"/expert-reviews/{r['id']}/accept", rev=r["rev"], json={"yes": True})

    async def ready(self, r, who="advocate"):
        for row in r["rows"]:
            r = await self(who, "POST", f"/expert-reviews/{r['id']}/points/{row['id']}/decide", rev=r["rev"], json={"decision": "keep"})
        return await self(who, "PUT", f"/expert-reviews/{r['id']}/note", rev=r["rev"], json={"text": "Sign once these are changed. ₹4,80,000 is at risk."})


@pytest.fixture()
def run(monkeypatch):
    import api.admin_dashboard_router as dash
    import api.advocate_studio_router as studio
    import api.expert_reviews_router as x
    import dependencies

    db = mm.AsyncMongoMockClient()["dhara_qa_reviews"]
    stored: dict[str, bytes] = {}

    async def put(path, data, content_type):
        stored[path] = data

    async def get(path):
        return stored[path], "application/octet-stream"

    async def erase(path):
        stored.pop(path, None)
    for target, name, value in ((x, "db", db), (studio, "db", db), (dash, "db", db), (x, "FEATURE_ON", True), (x, "put_raw_bytes", put), (x, "get_raw_bytes", get),
                                (studio, "delete_raw_object_strict", erase), (dependencies, "ADMIN_KEY", KEY["X-Admin-Key"])):
        monkeypatch.setattr(target, name, value)
    monkeypatch.setenv("ADMIN_KEY", KEY["X-Admin-Key"])
    dash._fails.clear()
    app = FastAPI()
    app.include_router(x.router, prefix="/api")
    app.include_router(dash.router, prefix="/api")

    async def signed_in(x_user: str = Header(...)):
        return {"id": x_user, "name": x_user.title(), "email": f"{x_user}@example.in"}
    app.dependency_overrides[dependencies.current_user] = signed_in

    def go(scenario):
        import asyncio

        async def main():
            await db.advocate_profiles.insert_one({"user_id": "advocate", "bar_council_number": "TEST/001/2006", "state_bar": "Sample Bar Council", "verified": True})
            await db.advocate_profiles.insert_one({"user_id": "newcomer", "bar_council_number": "TEST/002/2026", "verified": False})
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                await scenario(World(client, db, stored))
        asyncio.run(main())
    return go


def test_off_by_default(run, monkeypatch):
    import api.expert_reviews_router as x

    async def scenario(w):
        monkeypatch.setattr(x, "FEATURE_ON", False)
        await w("client", "GET", "/expert-reviews", 503)
        await w("client", "GET", "/admin/experts", 503, headers=KEY)
    run(scenario)
    assert os.environ.get("FEATURE_EXPERT_REVIEWS") is None


def test_advocates_are_never_listed(run):
    async def scenario(w):
        code = await w.expert()
        assert await w("client", "GET", "/experts?kind=legal") == []
        assert (await w("client", "GET", f"/experts/code/{code.lower()}"))["registration"] == "TEST/001/2006, Sample Bar Council"
        await w.expert("consultant", "hr", name="Test Consultant", title="HR consultant")
        assert [e["name"] for e in await w("client", "GET", "/experts?kind=hr")] == ["Test Consultant"]
        assert "legal" not in (await w("client", "GET", "/expert-reviews/options"))["listed"]
    run(scenario)


def test_an_advocate_needs_a_verified_bar_council_number(run):
    async def scenario(w):
        body = {"name": "Someone", "kind": "legal", "title": "Advocate", "since": 2006, "registration": "made up"}
        await w("client", "PUT", "/experts/me", 403, json=body)
        code = await w.expert("newcomer")  # the admin's tick alone is not enough
        assert (await w("newcomer", "GET", "/experts/me"))["expert"]["status"] == "pending"
        await w("client", "GET", f"/experts/code/{code}", 404)
        r = await w.with_file()
        await w("client", "POST", f"/expert-reviews/{r['id']}/send", 400, rev=r["rev"], json={"code": code, "consent": True})
        # Verification withdrawn after accepting: no signature.
        r = await w.ready(await w.accepted(r, await w.expert()))
        await w.db.advocate_profiles.update_one({"user_id": "advocate"}, {"$set": {"verified": False}})
        await w("advocate", "POST", f"/expert-reviews/{r['id']}/sign", 400, rev=r["rev"], json={"yes": True})
    run(scenario)


def test_only_msafe_checks_experts(run):
    async def scenario(w):
        await w("consultant", "PUT", "/experts/me", json={"name": "Test Consultant", "kind": "hr", "title": "HR", "since": 2010})
        await w("consultant", "POST", "/admin/experts/consultant", 401, json={"ok": True, "note": "me"})
        assert [e["email"] for e in await w("x", "GET", "/admin/experts", headers=KEY)] == [None]
        await w("x", "POST", "/admin/experts/consultant", 400, headers=KEY, json={"ok": True, "note": " "})
        await w.expert("consultant", "hr")
        # Changing the details sends them back to be checked.
        assert (await w("consultant", "PUT", "/experts/me", json={"name": "New Name", "kind": "finance", "title": "CFO", "since": 2010}))["expert"]["status"] == "pending"
    run(scenario)


def test_staff_check_experts_on_the_dashboard(run):
    async def scenario(w):
        async def check(who, decision, status=200, key=KEY, seen=None, **kw):
            row = next(e for e in (await w("x", "GET", "/admin/dash/experts", headers=KEY))["experts"] if e["user_id"] == who)
            await w("x", "POST", f"/admin/dash/experts/{who}/check", status, headers=key, json={"decision": decision, "note": "Found in the roll", "seen": seen or row["seen"]} | kw)
            return row
        await w("x", "GET", "/admin/dash/experts", 401)
        # An advocate needs the number found in the roll; accepting confirms it.
        await w("newcomer", "PUT", "/experts/me", json={"name": "Test Newcomer", "kind": "legal", "title": "Advocate", "since": 2020})
        await check("newcomer", "accept", 401, key={"X-Admin-Key": "wrong"}, bar_found=True)
        await check("newcomer", "accept", 400)
        await check("newcomer", "accept", 400, bar_found=True, note=" ")
        row = await check("newcomer", "accept", bar_found=True)
        assert (row["name"], row["registration"], row["bar_verified"]) == ("Test Newcomer", "TEST/002/2026", False)
        me = (await w("newcomer", "GET", "/experts/me"))["expert"]
        assert me["status"] == "verified"
        # Details changed after the checker opened them: nothing is accepted.
        old = row["seen"]
        await w("newcomer", "PUT", "/experts/me", json={"name": "Another Name", "kind": "legal", "title": "Advocate", "since": 2020})
        await check("newcomer", "accept", 409, seen=old, bar_found=True)
        assert (await w("newcomer", "GET", "/experts/me"))["expert"]["status"] == "pending"
        # Stopped while holding a review: no signature, and no new work.
        code = await w.expert()
        r = await w.ready(await w.accepted(await w.with_file(), code))
        assert (await check("advocate", "stop"))["in_hand"] == 1
        await w("advocate", "POST", f"/expert-reviews/{r['id']}/sign", 400, rev=r["rev"], json={"yes": True})
        await w("client", "GET", f"/experts/code/{code}", 404)
        assert [a["action"] async for a in w.db.admin_audit.find({})] == ["expert_accept", "expert_stop"]
    run(scenario)


def test_from_contract_to_signed_pdf(run):
    async def scenario(w):
        code, r = await w.expert(), await w.with_file()
        path = f"/expert-reviews/{r['id']}"
        assert [(p["current"], p["recommended"]) for p in r["rows"]][:3] == [
            ("Net 90", "Net 30"), ("Uncapped liability", "Capped at 12 months of fees"), ("3-year automatic renewal", "Right to leave on 60 days' notice")]
        await w("stranger", "GET", path, 404)
        await w("client", "POST", path + "/send", 400, rev=r["rev"], json={"code": code, "consent": False})
        r = await w("client", "POST", path + "/send", rev=r["rev"], json={"code": code, "consent": True})
        early = await w("advocate", "GET", path)
        assert early["prepared_for"] and early["document"] is None and early["rows"] == []
        await w("advocate", "GET", path + "/document", 404)
        await w("client", "POST", path + "/accept", 403, rev=r["rev"], json={"yes": True})
        r = await w("advocate", "POST", path + "/accept", rev=r["rev"], json={"yes": True})
        assert await w("advocate", "GET", path + "/document") == CONTRACT.encode()
        await w("advocate", "POST", path + "/sign", 400, rev=r["rev"], json={"yes": True})
        r = await w.ready(r)
        assert (await w("client", "GET", path))["note"] == ""  # unfinished advice stays with the expert
        await w("advocate", "POST", path + "/sign", 409, rev=1, json={"yes": True})
        r = await w("advocate", "POST", path + "/sign", rev=r["rev"], json={"yes": True})
        seen = await w("client", "GET", path)
        assert seen["state"] == "signed" and seen["intact"] and seen["signoff"]["name"] == "Test Advocate"
        from pypdf import PdfReader
        text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(await w("client", "GET", path + "/report"))).pages)
        for words in ("Net 90", "Net 30", "Test Advocate", "SIGNED OFF", "TEST/001/2006", "₹4,80,000", "DHARA by Calviltech"):
            assert words in text, words
        # Anything changed behind the signature shows, and there is no file to pass around.
        await w.db.er_reviews.update_one({"id": r["id"]}, {"$set": {"note": "Changed"}})
        assert (await w("client", "GET", path))["intact"] is False
        await w("client", "GET", path + "/report", 400)
    run(scenario)


def test_cash_flow_gives_an_excel_file_in_rupees(run):
    async def scenario(w):
        code = await w.expert("cfo", "finance", name="Test CFO", title="Fractional CFO")
        r = await w("client", "POST", "/expert-reviews", 201, json={"kind": "finance", "title": "13-week cash forecast", "prepared_for": "Founder"})
        r = await w("client", "PUT", f"/expert-reviews/{r['id']}/cash", rev=r["rev"], json=CASH)
        assert any("₹1,30,000" in p["current"] for p in r["rows"])
        r = await w.ready(await w.accepted(r, code, "cfo"), "cfo")
        await w("cfo", "POST", f"/expert-reviews/{r['id']}/sign", rev=r["rev"], json={"yes": True})
        import openpyxl
        book = openpyxl.load_workbook(io.BytesIO(await w("client", "GET", f"/expert-reviews/{r['id']}/report")))
        assert len(book.sheetnames) == 2
    run(scenario)


def test_a_file_that_cannot_be_read_never_looks_complete(run, monkeypatch):
    import api.expert_reviews_router as x
    monkeypatch.setattr(x.ocr, "available", lambda lang="en": False)

    async def scenario(w):
        from PIL import Image
        png = io.BytesIO()
        Image.new("RGB", (40, 40), "white").save(png, "PNG")
        r = await w.with_file("handbook.png", png.getvalue(), "hr")
        assert r["document"]["pages_read"] == 0 and r["rows"] == []
        await w("client", "POST", f"/expert-reviews/{r['id']}/document", 400, rev=r["rev"], files={"file": ("talk.mp3", b"ID3")})
        # A replaced file is erased, and so is everything when the review is deleted.
        r = await w("client", "POST", f"/expert-reviews/{r['id']}/document", rev=r["rev"], files={"file": ("handbook.txt", b"Employee handbook")})
        assert len(w.stored) == 1 and r["rows"]
        await w("client", "DELETE", f"/expert-reviews/{r['id']}")
        assert not w.stored and not await w("client", "GET", "/expert-reviews")
    run(scenario)


def test_account_deletion(run):
    from api.expert_reviews_router import forget_user

    async def scenario(w):
        code = await w.expert()
        open_one = await w.accepted(await w.with_file(), code)
        done = await w.ready(await w.accepted(await w.with_file(), code))
        await w("advocate", "POST", f"/expert-reviews/{done['id']}/sign", rev=done["rev"], json={"yes": True})
        await forget_user(w.db, "advocate")
        assert (await w("client", "GET", f"/expert-reviews/{open_one['id']}"))["state"] == "returned"
        assert (await w("client", "GET", f"/expert-reviews/{done['id']}"))["signoff"]["name"] == "Test Advocate"
        await w("advocate", "GET", f"/expert-reviews/{done['id']}", 404)
        await forget_user(w.db, "client")
        assert not w.stored and not await w.db.er_reviews.count_documents({})
    run(scenario)


def test_the_starter_checklist_says_so():
    assert rules.APPROVED_BY is None and "starter" in rules.VERSION
    assert checklist.look(rules.HR, [{"page": 1, "text": "Welcome"}], False, None, "en") == []
    assert logic.WEEKS == 13
