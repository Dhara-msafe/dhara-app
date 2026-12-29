"""
expert_reviews_router.py: a contract, HR handbook or 13-week cash flow, checked and signed off by a named professional.

Prefix : /api/expert-reviews, /api/experts, /api/admin/experts
Flag   : FEATURE_EXPERT_REVIEWS must be "true"; otherwise every call gives 503.
Access : the client who owns the review and the expert it was sent to. Anyone else gets 404.
         Before accepting, the expert sees only the names, for a conflict check.
Experts: a person at Calviltech checks every expert (X-Admin-Key). A legal expert must also be an advocate whose
         Bar Council number DHARA has verified. Advocates are never listed or searchable: the client enters
         the code of an advocate they already chose (see rules.LISTED).
Writes : each names the revision it was made on (X-Review-Rev). An out-of-date one gets 409 and changes nothing.
Rules  : expert_review/logic.py. DHARA takes no payment here and gives no opinion; no AI is used.

Reviews are in er_reviews, experts in er_experts, and er_audit keeps who did what (never the text).
Files are in DHARA's file storage; st_trash lists those still to be erased.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import uuid
from typing import Callable, Dict, List, Literal, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Header, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import fir_pdf
from advocate_studio import ocr, reading
from api.advocate_studio_router import _erase_files, _one_scan
from dependencies import check_admin_key, current_user, db
from expert_review import checklist, files, logic, rules
from fir_storage import get_raw_bytes, put_raw_bytes

logger = logging.getLogger("expert_reviews")

FEATURE_ON = os.environ.get("FEATURE_EXPERT_REVIEWS", "false").lower() == "true"
FILES_PREFIX, BRAND, MAX_REVIEWS = "msafe-legal-aid/expert-reviews", "DHARA by Calviltech", 50
_CHANGED = "This review was changed somewhere else. It has been refreshed. Check it and try again."
_READABLE = ("pdf", "docx", "txt", "md", *reading.PICTURES)

router = APIRouter(tags=["expert-reviews"])


# ── Access ───────────────────────────────────────────────────────────────────

def _on() -> None:
    if not FEATURE_ON:
        raise HTTPException(503, "Expert reviews are not switched on.")


async def _user(_: None = Depends(_on), user: dict = Depends(current_user)) -> dict:
    return user


def _admin(_: None = Depends(_on), x_admin_key: Optional[str] = Header(None)) -> None:
    check_admin_key(x_admin_key)


def _rev(x_review_rev: int = Header(..., ge=1)) -> int:
    return x_review_rev


def _name(user: dict) -> str:
    return user.get("name") or user.get("email") or "DHARA user"


def _try(fn: Callable, *args):
    try:
        return fn(*args)
    except logic.Problem as exc:
        raise HTTPException(400, str(exc))


async def _load(review_id: str, user: dict, side: Optional[str] = None) -> dict:
    r = await db.er_reviews.find_one({"id": review_id}, {"_id": 0})
    role = None if not r else "client" if r["owner_id"] == user["id"] else "expert" if r["expert_id"] == user["id"] else None
    if not role:
        raise HTTPException(404, "Review not found.")
    if side and role != side:
        raise HTTPException(403, "Only the client can do this." if side == "client" else "Only the expert can do this.")
    return r


async def _audit(user_id: str, action: str, target: str) -> None:
    await db.er_audit.insert_one({"id": str(uuid.uuid4()), "user_id": user_id, "action": action, "target": target, "at": logic.now()})


async def _change(review_id: str, user: dict, rev: int, side: str, action: str, edit: Callable[[dict], None]) -> dict:
    r = await _load(review_id, user, side)
    if r["rev"] != rev:
        raise HTTPException(409, _CHANGED)
    _try(edit, r)
    r["rev"] = rev + 1
    if not (await db.er_reviews.replace_one({"id": review_id, "rev": rev}, dict(r))).matched_count:
        raise HTTPException(409, _CHANGED)
    await _audit(user["id"], "review." + action, review_id)
    return logic.view(r, user["id"])


# ── Experts ──────────────────────────────────────────────────────────────────

class ExpertIn(BaseModel):
    name: str = Field(..., max_length=100)
    kind: Literal["legal", "hr", "finance"]
    title: str = Field(..., max_length=80)
    since: int
    registration: str = Field("", max_length=120)


class CheckIn(BaseModel):
    ok: bool
    note: str = Field(..., max_length=500)


async def _expert(where: dict) -> Optional[dict]:
    """An expert as they stand today. An advocate counts only while DHARA has their Bar Council number verified."""
    e = await db.er_experts.find_one(where, {"_id": 0})
    if e and e["kind"] == "legal" and e["status"] == "verified" and not await db.advocate_profiles.find_one({"user_id": e["user_id"], "verified": True}):
        e["status"] = "pending"
    return e


def _mine(e: Optional[dict]) -> dict:
    return {"expert": e and logic.card(e) | {k: e[k] for k in ("status", "code", "checked_note")}}


@router.get("/expert-reviews/options")
async def options(user: dict = Depends(_user)):
    return {"listed": rules.LISTED, "regions": rules.REGIONS, "currency": rules.CURRENCY, "weeks": logic.WEEKS,
            "checklist": rules.VERSION, "checklist_approved_by": rules.APPROVED_BY}


@router.get("/experts/me")
async def my_expert(user: dict = Depends(_user)):
    return _mine(await _expert({"user_id": user["id"]}))


@router.put("/experts/me")
async def save_expert(body: ExpertIn, user: dict = Depends(_user)):
    """Any change goes back for checking, so a checked badge always belongs to the details shown."""
    registration = body.registration
    if body.kind == "legal":
        profile = await db.advocate_profiles.find_one({"user_id": user["id"]})
        if not profile:
            raise HTTPException(403, "Register as an advocate in DHARA first. Your Bar Council number is checked there.")
        registration = ", ".join(x for x in (profile.get("bar_council_number"), profile.get("state_bar")) if x)
    e = _try(logic.new_expert, user["id"], body.name, body.kind, body.title, body.since, registration, "")
    old = await db.er_experts.find_one({"user_id": user["id"]})
    if old:
        e["code"] = old["code"]
    await db.er_experts.replace_one({"user_id": user["id"]}, dict(e), upsert=True)
    await _audit(user["id"], "expert.apply", user["id"])
    return _mine(e)


@router.get("/experts")
async def list_experts(kind: str, user: dict = Depends(_user)):
    if kind not in rules.LISTED:
        return []
    found = [e async for e in db.er_experts.find({"kind": kind, "status": "verified", "user_id": {"$ne": user["id"]}}, {"_id": 0})]
    # By name only: no ranking, ratings or paid places.
    return [logic.card(e) | {"code": e["code"]} for e in sorted(found, key=lambda e: e["name"].lower())]


@router.get("/experts/code/{code}")
async def expert_by_code(code: str, user: dict = Depends(_user)):
    e = await _expert({"code": code.strip().upper()})
    if not e or e["status"] != "verified":
        raise HTTPException(404, "No checked expert has that code.")
    return logic.card(e) | {"code": e["code"]}


@router.get("/admin/experts")
async def experts_to_check(_: None = Depends(_admin)):
    out = []
    async for e in db.er_experts.find({"status": "pending"}, {"_id": 0}):
        person = await db.users.find_one({"id": e["user_id"]}, {"_id": 0, "email": 1}) or {}
        bar = await db.advocate_profiles.find_one({"user_id": e["user_id"], "verified": True}) if e["kind"] == "legal" else None
        out.append(logic.card(e) | {"user_id": e["user_id"], "email": person.get("email"), "bar_council_verified": bool(bar)})
    return out


@router.post("/admin/experts/{user_id}")
async def check_expert(user_id: str, body: CheckIn, _: None = Depends(_admin)):
    if not body.note.strip():
        raise HTTPException(400, "Write how the credentials were checked.")
    done = await db.er_experts.update_one({"user_id": user_id, "status": "pending"}, {"$set": {
        "status": "verified" if body.ok else "rejected", "checked_at": logic.now(), "checked_by": "admin", "checked_note": body.note.strip()}})
    if not done.matched_count:
        raise HTTPException(404, "Nobody with that id is waiting to be checked.")
    await _audit("admin", "expert.verified" if body.ok else "expert.rejected", user_id)
    return {"ok": True}


# ── Reviews: the client ──────────────────────────────────────────────────────

class ReviewIn(BaseModel):
    kind: Literal["legal", "hr", "finance"]
    title: str = Field(..., max_length=160)
    prepared_for: str = Field(..., max_length=160)
    other_side: str = Field("", max_length=160)
    ask: str = Field("", max_length=2000)
    party: Optional[Literal["supplier", "buyer"]] = None


class CashIn(BaseModel):
    opening: float
    start: str = Field("", max_length=10)
    lines: Dict[str, List[float]]
    assumptions: str = Field("", max_length=2000)


class SendIn(BaseModel):
    code: str = Field(..., max_length=20)
    consent: bool = False


class YesIn(BaseModel):
    yes: bool = False


class TextIn(BaseModel):
    text: str = Field("", max_length=6000)


class PointIn(BaseModel):
    topic: str = Field(..., max_length=120)
    current: str = Field(..., max_length=400)
    recommended: str = Field(..., max_length=400)
    why: str = Field("", max_length=1000)


class DecideIn(BaseModel):
    decision: Literal["keep", "leave_out"]


@router.get("/expert-reviews")
async def list_reviews(user: dict = Depends(_user)):
    rows = db.er_reviews.find({"$or": [{"owner_id": user["id"]}, {"expert_id": user["id"]}]}, {"_id": 0}).sort("updated_at", -1)
    return [logic.summary(r, user["id"]) async for r in rows]


@router.post("/expert-reviews", status_code=201)
async def create_review(body: ReviewIn, user: dict = Depends(_user)):
    if await db.er_reviews.count_documents({"owner_id": user["id"]}) >= MAX_REVIEWS:
        raise HTTPException(400, f"You can keep {MAX_REVIEWS} reviews. Delete one first.")
    r = _try(logic.new_review, user["id"], _name(user), body.kind, body.title, body.prepared_for, body.other_side, body.ask, body.party)
    await db.er_reviews.insert_one(dict(r))
    await _audit(user["id"], "review.create", r["id"])
    return logic.view(r, user["id"])


@router.get("/expert-reviews/{review_id}")
async def get_review(review_id: str, user: dict = Depends(_user)):
    return logic.view(await _load(review_id, user), user["id"])


@router.delete("/expert-reviews/{review_id}")
async def delete_review(review_id: str, user: dict = Depends(_user)):
    r = await _load(review_id, user, "client")
    await db.er_reviews.delete_one({"id": review_id})
    await _audit(user["id"], "review.delete", review_id)
    if r.get("file_path"):
        await _erase_files([r["file_path"]])
    return {"ok": True}


async def _read(name: str, data: bytes) -> tuple[list[dict], int, int]:
    """(passages, pages in the file, pages read). Pages that are pictures are read by OCR, as far as one request allows."""
    got = await run_in_threadpool(reading.read_file, name, data)
    passages, unread = got["passages"], got["unread_pages"]
    if unread and reading.can_scan(name, data) and ocr.available("en"):
        try:
            async with _one_scan:
                scanned = await run_in_threadpool(ocr.read_some, data, unread, "en")
        except Exception as exc:  # the expert still gets the file; the count below shows the gap
            logger.warning("[expert-reviews] scan not read: %s", type(exc).__name__)
            scanned = {}
        clear = {page: text for page, (text, weak) in scanned.items() if text and not weak}
        passages, unread = reading.add_pages(passages, clear), [p for p in unread if p not in clear]
    return passages, got["pages_total"], got["pages_total"] - len(unread)


@router.post("/expert-reviews/{review_id}/document")
async def add_document(review_id: str, file: UploadFile = File(...), user: dict = Depends(_user), rev: int = Depends(_rev)):
    r = await _load(review_id, user, "client")
    name = re.sub(r"[\\/\x00-\x1f\"]", "_", file.filename or "document")[-120:]
    if name.lower().rsplit(".", 1)[-1] not in _READABLE:
        raise HTTPException(400, "Add a PDF, a Word file (.docx), a text file or a photo.")
    data = await file.read(reading.MAX_BYTES + 1)
    try:
        passages, total, read = await _read(name, data)
    except reading.CannotRead as exc:
        raise HTTPException(400, str(exc))
    points = checklist.look(rules.LEGAL if r["kind"] == "legal" else rules.HR, passages, read == total, r["party"], r["lang"])
    path = f"{FILES_PREFIX}/{user['id']}/{review_id}/{uuid.uuid4()}"
    doc = {"name": name, "type": reading.media_type(name), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "pages": total, "pages_read": read}

    def edit(x: dict) -> None:
        logic.set_document(x, doc, points, _name(user))
        x["file_path"] = path
    _try(edit, dict(r, history=[]))  # refuse before storing anything
    try:
        await put_raw_bytes(path, data, doc["type"])
    except Exception as exc:
        logger.warning("[expert-reviews] file not stored: %s", type(exc).__name__)
        raise HTTPException(503, "The file could not be stored. Try again.")
    try:
        out = await _change(review_id, user, rev, "client", "document", edit)
    except HTTPException:
        await _erase_files([path])
        raise
    if r.get("file_path"):
        await _erase_files([r["file_path"]])
    return out


@router.put("/expert-reviews/{review_id}/cash")
async def save_cash(review_id: str, body: CashIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    cash = body.model_dump() | {"currency": rules.CURRENCY}
    return await _change(review_id, user, rev, "client", "cash",
                         lambda r: logic.set_cash(r, cash, _name(user), lambda c: checklist.cash_look(c, r["lang"], rules.money)))


@router.post("/expert-reviews/{review_id}/send")
async def send_review(review_id: str, body: SendIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    e = await _expert({"code": body.code.strip().upper()})
    if not e:
        raise HTTPException(400, "No expert has that code.")
    return await _change(review_id, user, rev, "client", "send", lambda r: logic.send(r, e, body.consent, _name(user)))


@router.post("/expert-reviews/{review_id}/withdraw")
async def withdraw_review(review_id: str, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "client", "withdraw", lambda r: logic.withdraw(r, _name(user)))


# ── Reviews: the expert ──────────────────────────────────────────────────────

@router.post("/expert-reviews/{review_id}/accept")
async def accept_review(review_id: str, body: YesIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "expert", "accept", lambda r: logic.accept(r, body.yes, r["expert"]["name"]))


@router.post("/expert-reviews/{review_id}/return")
async def return_review(review_id: str, body: TextIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    await _change(review_id, user, rev, "expert", "return", lambda r: logic.give_back(r, body.text, r["expert"]["name"]))
    return {"status": "returned"}


@router.post("/expert-reviews/{review_id}/points")
async def add_point(review_id: str, body: PointIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "expert", "point",
                         lambda r: logic.save_row(r, None, body.topic, body.current, body.recommended, body.why, r["expert"]["name"]))


@router.put("/expert-reviews/{review_id}/points/{point_id}")
async def edit_point(review_id: str, point_id: str, body: PointIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "expert", "point",
                         lambda r: logic.save_row(r, point_id, body.topic, body.current, body.recommended, body.why, r["expert"]["name"]))


@router.post("/expert-reviews/{review_id}/points/{point_id}/decide")
async def decide_point(review_id: str, point_id: str, body: DecideIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "expert", "decide", lambda r: logic.decide(r, point_id, body.decision, r["expert"]["name"]))


@router.put("/expert-reviews/{review_id}/note")
async def save_note(review_id: str, body: TextIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "expert", "note", lambda r: logic.set_note(r, body.text, r["expert"]["name"]))


@router.post("/expert-reviews/{review_id}/sign")
async def sign_review(review_id: str, body: YesIn, user: dict = Depends(_user), rev: int = Depends(_rev)):
    e = await _expert({"user_id": user["id"]})
    if not e:
        raise HTTPException(404, "Review not found.")
    return await _change(review_id, user, rev, "expert", "sign", lambda r: logic.sign(r, e, body.yes))


@router.post("/expert-reviews/{review_id}/reopen")
async def reopen_review(review_id: str, user: dict = Depends(_user), rev: int = Depends(_rev)):
    return await _change(review_id, user, rev, "expert", "reopen", lambda r: logic.reopen(r, r["expert"]["name"]))


# ── Files ────────────────────────────────────────────────────────────────────

def _file(data: bytes, name: str, media_type: str) -> Response:
    return Response(data, media_type=media_type, headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}",
                                                          "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})


@router.get("/expert-reviews/{review_id}/document")
async def get_document(review_id: str, user: dict = Depends(_user)):
    r = await _load(review_id, user)
    if not logic.view(r, user["id"])["document"]:  # an expert who has not accepted yet sees no papers
        raise HTTPException(404, "File not found.")
    try:
        data = (await get_raw_bytes(r["file_path"]))[0]
    except Exception as exc:
        logger.warning("[expert-reviews] file not opened: %s", type(exc).__name__)
        raise HTTPException(503, "The file could not be opened. Try again.")
    return _file(data, r["document"]["name"], r["document"]["type"])


def _pdf(r: dict) -> bytes:
    fir_pdf._register_fonts()  # fonts that can print ₹ and Hindi
    return files.report_pdf(r, BRAND, rules.PAGE, "Hind-Regular", "Hind-Bold")


@router.get("/expert-reviews/{review_id}/report")
async def get_report(review_id: str, user: dict = Depends(_user)):
    r = await _load(review_id, user)
    if r["state"] != "signed" or not logic.intact(r):
        raise HTTPException(400, "There is no valid sign-off to download.")
    name = re.sub(r"[^\w\- ]", "", r["title"]).strip().replace(" ", "_") or "review"
    if r["kind"] == "finance":
        return _file(await run_in_threadpool(files.forecast_xlsx, r, BRAND), name + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    return _file(await run_in_threadpool(_pdf, r), name + ".pdf", "application/pdf")


# ── Account deletion ─────────────────────────────────────────────────────────

async def forget_user(db, user_id: str) -> dict:
    """Erase the person's own reviews and files. Work they had as an expert goes back to the clients;
    a review they already signed stays with the client who holds it."""
    paths = [r["file_path"] async for r in db.er_reviews.find({"owner_id": user_id, "file_path": {"$exists": True}}, {"_id": 0, "file_path": 1})]
    if paths:
        await _erase_files(paths)
    counts = {"er_reviews": (await db.er_reviews.delete_many({"owner_id": user_id})).deleted_count,
              "er_experts": (await db.er_experts.delete_many({"user_id": user_id})).deleted_count,
              "er_audit": (await db.er_audit.delete_many({"user_id": user_id})).deleted_count}
    await db.er_reviews.update_many({"expert_id": user_id, "state": {"$in": ["sent", "accepted"]}}, {
        "$set": {"state": "returned", "expert_id": None, "expert": None, "returned_reason": "The expert closed their account."}, "$inc": {"rev": 1}})
    await db.er_reviews.update_many({"expert_id": user_id}, {"$set": {"expert_id": None}, "$inc": {"rev": 1}})
    return counts
