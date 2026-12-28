"""
advocate_studio_router.py — Advocate Studio API.

Prefix : /api/studio
Flag   : FEATURE_ADVOCATE_STUDIO must be "true"; otherwise every call gives 503.
Auth   : signed-in user with an advocate profile. Recording a review, exporting
         and handing over also need a verified profile (the same founder rule
         as the consultation notetaker).

A matter is an nt_matters record, shared with the notetaker. Its working file
is one st_workspaces document. Document text is in st_passages, and st_audit
keeps who did what (never the text). Attached files are in DHARA's file storage
under studio/<owner>/; st_trash lists files that still have to be erased there.

Access : the owner, and advocates the owner added as reviewers. A reviewer can
         read everything, check case citations and record a review, and can
         change nothing else.
         Anyone else gets 404, the same answer as for a matter that is not there.
Writes : every write names the revision it was made on (X-Studio-Rev). If the
         file has moved on, the answer is 409 and nothing is saved, so two
         people, or two taps, cannot overwrite or repeat each other.
Rules  : what is ready, stale or blocked is worked out in advocate_studio/workspace.py.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import uuid
from datetime import date
from typing import Callable, List, Literal, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from advocate_studio import case_law, citations, export, judgment_search, legal_answer, ocr, playbook, reading
from advocate_studio import workspace as w
from dependencies import corpus_db, current_user, db, meter_llm_use
from fir_storage import delete_raw_object_strict, get_raw_bytes, put_raw_bytes

logger = logging.getLogger("advocate_studio")

FEATURE_ON = os.environ.get("FEATURE_ADVOCATE_STUDIO", "false").lower() == "true"

router = APIRouter(prefix="/studio", tags=["advocate-studio"])

_LIMITS = {"documents": 100, "facts": 500, "issues": 50, "authorities": 200, "orders": 200,
           "hearings": 200, "annotations": 500, "handovers": 100, "reviewers": 10}


# ── Access ───────────────────────────────────────────────────────────────────

async def _advocate(user: dict = Depends(current_user)) -> dict:
    if not FEATURE_ON:
        raise HTTPException(503, "Advocate Studio is not switched on.")
    profile = await db.advocate_profiles.find_one({"user_id": user["id"]})
    if not profile:
        raise HTTPException(403, "Register as an advocate to use Advocate Studio.")
    return {**user, "verified_advocate": bool(profile.get("verified"))}


async def _verified(user: dict = Depends(_advocate)) -> dict:
    if not user["verified_advocate"]:
        raise HTTPException(403, "This opens when your Bar Council number has been checked. That is still pending.")
    return user


def _rev(x_studio_rev: int = Header(..., ge=1)) -> int:
    return x_studio_rev


def _name(user: dict) -> str:
    return user.get("name") or user.get("email") or "Advocate"


async def _load(matter_id: str, user: dict, *, write: bool = False) -> tuple[dict, dict]:
    """(matter, workspace) if this person may see it. Otherwise 404."""
    uid = user["id"]
    ws = await db.st_workspaces.find_one({"matter_id": matter_id}, {"_id": 0})
    if ws:
        reviewer = any(r["user_id"] == uid for r in ws["reviewers"])
        if ws["owner_id"] != uid and not reviewer:
            raise HTTPException(404, "Matter not found.")
        matter = await db.nt_matters.find_one({"id": matter_id, "owner_id": ws["owner_id"]}, {"_id": 0})
    else:
        matter = await db.nt_matters.find_one({"id": matter_id, "owner_id": uid}, {"_id": 0})
        if matter:  # a matter made in the notetaker, opened here for the first time
            ws = w.new_workspace(matter_id, uid)
            await db.st_workspaces.update_one({"matter_id": matter_id}, {"$setOnInsert": ws}, upsert=True)
            ws = await db.st_workspaces.find_one({"matter_id": matter_id}, {"_id": 0})
    if not matter or not ws:
        raise HTTPException(404, "Matter not found.")
    if write and ws["owner_id"] != uid:
        raise HTTPException(403, "Only the advocate who owns this matter can change it.")
    return matter, ws


async def _audit(matter_id: str, user: dict, action: str, rev: int) -> None:
    await db.st_audit.insert_one({"id": str(uuid.uuid4()), "matter_id": matter_id, "user_id": user["id"],
                                  "action": action, "rev": rev, "at": w.now()})


def _check_rev(ws: dict, rev: int) -> None:
    if ws["rev"] != rev:
        raise HTTPException(409, "This matter was changed somewhere else. It has been refreshed. Check it and try again.")


async def _save(ws: dict, matter: dict, user: dict, rev: int, action: str) -> dict:
    """Write the whole file, only if nobody else has since `rev`."""
    ws["rev"], ws["updated_at"] = rev + 1, w.now()
    done = await db.st_workspaces.replace_one({"matter_id": ws["matter_id"], "rev": rev}, dict(ws))
    if not done.matched_count:
        _check_rev({"rev": None}, rev)
    await _audit(ws["matter_id"], user, action, ws["rev"])
    return w.view(ws, matter, user["id"])


async def _change(matter_id: str, user: dict, rev: int, action: str, edit: Callable[[dict], None]) -> dict:
    matter, ws = await _load(matter_id, user, write=True)
    _check_rev(ws, rev)
    edit(ws)
    return await _save(ws, matter, user, rev, action)


def _item(items: list[dict], item_id: str, what: str) -> dict:
    found = w.find(items, item_id)
    if not found:
        raise HTTPException(404, f"{what} not found.")
    return found


def _room(items: list, kind: str) -> None:
    if len(items) >= _LIMITS[kind]:
        raise HTTPException(400, f"A matter can hold {_LIMITS[kind]} {kind}. Remove one first.")


async def _passages(doc: dict) -> list[dict]:
    row = await db.st_passages.find_one({"id": doc["passages_id"]}, {"_id": 0, "items": 1})
    return row["items"] if row else []


async def _passage(doc: dict, n: int) -> dict:
    found = next((p for p in await _passages(doc) if p["n"] == n), None)
    if not found:
        raise HTTPException(400, "That paragraph is not in this document.")
    return found


def _iso(value: Optional[str], what: str) -> Optional[str]:
    if not value or not value.strip():
        return None
    try:
        return date.fromisoformat(value.strip()).isoformat()
    except ValueError:
        raise HTTPException(400, f"{what} is not a real date. Use year-month-day, such as 2026-11-15.")


def _file(data: bytes, name: str) -> Response:
    return Response(data, media_type="application/zip", headers={
        "Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


# ── Attached files ───────────────────────────────────────────────────────────

FILES_PREFIX = "msafe-legal-aid/studio"
_MAX_ORIGINALS = 60 * 1024 * 1024  # in one download
_one_scan = asyncio.Semaphore(1)   # reading a scan uses a whole processor


async def _keep_file(user: dict, matter_id: str, name: str, data: bytes) -> Optional[dict]:
    """Store the attached file as it is. None if storage is down: the text is still kept."""
    file = {"path": f"{FILES_PREFIX}/{user['id']}/{matter_id}/{uuid.uuid4()}", "name": name, "type": reading.media_type(name)}
    try:
        await put_raw_bytes(file["path"], data, file["type"])
    except Exception as exc:
        logger.warning("[studio] file not stored: %s", type(exc).__name__)
        return None
    return file


async def _erase_files(paths: list[str]) -> None:
    """Erase stored files. One that cannot be erased now is tried again next time."""
    if paths:
        await db.st_trash.insert_many([{"path": p, "at": w.now()} for p in paths])
    async for row in db.st_trash.find({}).limit(200):
        try:
            await delete_raw_object_strict(row["path"])
        except Exception as exc:
            logger.warning("[studio] file not erased yet: %s", type(exc).__name__)
            return
        await db.st_trash.delete_one({"_id": row["_id"]})


async def _original(doc: dict) -> bytes:
    if not doc.get("file"):
        raise HTTPException(404, "The original file was not kept in DHARA.")
    try:
        return (await get_raw_bytes(doc["file"]["path"]))[0]
    except Exception as exc:
        logger.warning("[studio] file not opened: %s", type(exc).__name__)
        raise HTTPException(503, "The original file could not be opened. Try again.")


async def _originals(docs: list[dict]) -> dict[str, bytes]:
    """The originals for a download. Those past the size limit are left out, and the manifest says so."""
    out, used = {}, 0
    for doc in docs:
        if doc.get("file") and used + doc.get("file_bytes", 0) <= _MAX_ORIGINALS:
            out[doc["id"]] = await _original(doc)
            used += len(out[doc["id"]])
    return out


# ── Matters ──────────────────────────────────────────────────────────────────

class MatterIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    client_ref: Optional[str] = Field(None, max_length=200)


@router.get("/matters")
async def list_matters(user: dict = Depends(_advocate)):
    uid = user["id"]
    mine = {m["id"]: m async for m in db.nt_matters.find({"owner_id": uid, "status": "active"}, {"_id": 0})}
    spaces = {s["matter_id"]: s async for s in db.st_workspaces.find(
        {"$or": [{"owner_id": uid}, {"reviewers.user_id": uid}]}, {"_id": 0})}
    shared = [i for i in spaces if i not in mine]
    async for m in db.nt_matters.find({"id": {"$in": shared}, "status": "active"}, {"_id": 0}):
        mine[m["id"]] = m
    out = []
    for m in mine.values():
        ws = spaces.get(m["id"]) or w.new_workspace(m["id"], uid)
        v = w.view(ws, m, uid)
        following = next((s for s in v["stages"] if s["next"]), None)
        out.append({
            "id": m["id"], "title": m["title"], "client_ref": m.get("client_ref"), "is_owner": v["is_owner"],
            "updated_at": ws["updated_at"] if m["id"] in spaces else m["updated_at"],
            "done": sum(s["done"] for s in v["stages"]), "total": len(v["stages"]),
            "next": following["title"] if following else None,
            "state": v["instructions"].get("state"),
        })
    return sorted(out, key=lambda m: m["updated_at"], reverse=True)


@router.post("/matters", status_code=201)
async def create_matter(body: MatterIn, user: dict = Depends(_advocate)):
    title = body.title.strip()
    if not title:
        raise HTTPException(400, "Give the matter a name.")
    matter = {"id": str(uuid.uuid4()), "owner_id": user["id"], "title": title,
              "client_ref": (body.client_ref or "").strip() or None, "status": "active",
              "created_at": w.now(), "updated_at": w.now()}
    await db.nt_matters.insert_one(dict(matter))
    ws = w.new_workspace(matter["id"], user["id"])
    await db.st_workspaces.insert_one(dict(ws))
    await _audit(matter["id"], user, "matter.create", 1)
    return w.view(ws, matter, user["id"])


@router.get("/matters/{matter_id}")
async def get_matter(matter_id: str, user: dict = Depends(_advocate)):
    matter, ws = await _load(matter_id, user)
    return w.view(ws, matter, user["id"])


@router.delete("/matters/{matter_id}")
async def delete_workspace(matter_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Erase the studio file: documents, facts, drafts and history. The matter
    and its consultation notes stay, because the notetaker has its own rules."""
    _, ws = await _load(matter_id, user, write=True)
    _check_rev(ws, rev)
    await db.st_passages.delete_many({"matter_id": matter_id})
    await db.st_audit.delete_many({"matter_id": matter_id})
    await db.st_answers.delete_many({"matter_id": matter_id})
    await db.st_workspaces.delete_one({"matter_id": matter_id})
    await _erase_files([d["file"]["path"] for d in ws["documents"] if d.get("file")])
    if not await db.nt_consultations.count_documents({"matter_id": matter_id}):
        await db.nt_matters.delete_one({"id": matter_id, "owner_id": user["id"]})
    return {"ok": True}


@router.get("/matters/{matter_id}/history")
async def history(matter_id: str, user: dict = Depends(_advocate)):
    await _load(matter_id, user)
    rows = await db.st_audit.find({"matter_id": matter_id}, {"_id": 0}).sort("at", -1).to_list(200)
    names = {u["id"]: _name(u) async for u in db.users.find(
        {"id": {"$in": list({r["user_id"] for r in rows})}}, {"_id": 0, "id": 1, "name": 1, "email": 1})}
    return [{"action": r["action"], "at": r["at"], "rev": r["rev"], "by_name": names.get(r["user_id"], "Former user")} for r in rows]


# ── Reviewers ────────────────────────────────────────────────────────────────

class ReviewerIn(BaseModel):
    email: str = Field(..., min_length=3, max_length=200)


@router.post("/matters/{matter_id}/reviewers")
async def add_reviewer(matter_id: str, body: ReviewerIn, user: dict = Depends(_verified), rev: int = Depends(_rev)):
    email = body.email.strip()
    person = await db.users.find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}, {"_id": 0})
    profile = await db.advocate_profiles.find_one({"user_id": person["id"], "verified": True}) if person else None
    if not profile:
        raise HTTPException(404, "No verified advocate uses that email in DHARA. Ask them to register first.")
    if person["id"] == user["id"]:
        raise HTTPException(400, "The reviewer must be a different advocate.")

    def edit(ws: dict) -> None:
        if any(r["user_id"] == person["id"] for r in ws["reviewers"]):
            return
        _room(ws["reviewers"], "reviewers")
        ws["reviewers"].append({"user_id": person["id"], "name": _name(person), "added_at": w.now()})
    return await _change(matter_id, user, rev, "reviewer.add", edit)


@router.delete("/matters/{matter_id}/reviewers/{reviewer_id}")
async def remove_reviewer(matter_id: str, reviewer_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        ws["reviewers"] = [r for r in ws["reviewers"] if r["user_id"] != reviewer_id]
    return await _change(matter_id, user, rev, "reviewer.remove", edit)


# ── 1. Instructions ──────────────────────────────────────────────────────────

class InstructionsIn(BaseModel):
    client: str = Field("", max_length=200)
    role: str = Field("", max_length=100)
    opponent: str = Field("", max_length=200)
    story: str = Field("", max_length=20_000)
    objective: str = Field("", max_length=4000)
    state: str = Field("", max_length=60)
    forum: str = Field("", max_length=200)
    incident_date: Optional[str] = None
    transaction_date: Optional[str] = None
    assessment_date: Optional[str] = None
    acknowledged: bool = False


@router.put("/matters/{matter_id}/instructions")
async def save_instructions(matter_id: str, body: InstructionsIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    data = {k: v.strip() if isinstance(v, str) else v for k, v in body.model_dump().items()}
    for key, what in (("incident_date", "The incident date"), ("transaction_date", "The transaction date"),
                      ("assessment_date", "The assessment date")):
        data[key] = _iso(data[key], what)
    if data["incident_date"] and data["assessment_date"] and data["incident_date"] > data["assessment_date"]:
        raise HTTPException(400, "The incident date is after the assessment date.")

    def edit(ws: dict) -> None:
        ws["instructions"] = data
        for a in ws["research"]["authorities"]:
            a["date_warning"] = _date_warning(a.get("act_name"), data["incident_date"])
    return await _change(matter_id, user, rev, "instructions.save", edit)


# ── 2. Documents ─────────────────────────────────────────────────────────────

Kind = Literal["document", "contract", "judgment", "order", "correspondence", "evidence"]
Lang = Literal["en", "hi", "mr", "bn", "ta", "te", "kn", "ml", "gu", "pa", "or", "as", "ur"]
Section = Literal["instructions", "documents", "facts", "research", "draft", "review", "citations", "orders", "contracts", "judgments", "handover", "ask"]


class TextDocIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    kind: Kind = "document"
    text: str = Field(..., min_length=1, max_length=reading.MAX_CHARS)


class DocTextIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=reading.MAX_CHARS)


class ReadIn(BaseModel):
    lang: Optional[Lang] = None
    again: bool = False


class DocPatch(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    kind: Optional[Kind] = None
    included: Optional[bool] = None
    exclude_reason: Optional[str] = Field(None, max_length=500)
    acknowledged: Optional[bool] = None


async def _store(matter_id: str, user: dict, rev: int, *, doc_id: Optional[str], title: str, kind: str,
                 result: dict, source: str, extra: Optional[dict] = None, new_version: bool = True,
                 action: Optional[str] = None) -> dict:
    """Add a document, or a new version of one. Text goes in first, so a
    document in the file always has its passages; a lost race leaves none behind."""
    matter, ws = await _load(matter_id, user, write=True)
    _check_rev(ws, rev)
    passages = result.pop("passages")
    text_sha = w.fingerprint([[p["page"], p["text"]] for p in passages])
    fields = {"to_scan": [], "scanned_pages": [], "weak_pages": [], **result, "text_sha": text_sha, "source": source,
              "added_at": w.now(), **(extra or {})}
    old: dict = {}
    if doc_id:
        doc = _item(ws["documents"], doc_id, "Document")
        old = dict(doc)
        doc.update(fields, version=doc["version"] + new_version, ack=None)
        _follow_text(ws, doc, passages)
    else:
        _room(ws["documents"], "documents")
        doc = {"id": str(uuid.uuid4()), "title": title, "kind": kind, "version": 1, "included": True,
               "exclude_reason": None, "ack": None, "file": None, "file_sha": None, **fields}
        ws["documents"].append(doc)
    row = {"id": str(uuid.uuid4()), "matter_id": matter_id, "owner_id": user["id"], "doc_id": doc["id"],
           "version": doc["version"], "items": passages}
    # Keyed by its own id: a second writer racing on this version has another row,
    # and only the row of the one that wins the revision check is kept.
    doc["passages_id"] = row["id"]
    await db.st_passages.insert_one(row)
    try:
        view = await _save(ws, matter, user, rev, action or ("document.replace" if doc_id else "document.add"))
    except HTTPException:
        await db.st_passages.delete_one({"id": row["id"]})
        raise
    if old:
        await db.st_passages.delete_one({"id": old["passages_id"]})
        if old.get("file") and old["file"] != doc["file"]:
            await _erase_files([old["file"]["path"]])
    return view


def _follow_text(ws: dict, doc: dict, passages: list[dict]) -> None:
    """A new version arrived. Links whose exact paragraph is still there follow it,
    but have to be checked again. The others stay on the old version and say so."""
    where = {p["text"]: p for p in reversed(passages)}
    for fact in ws["facts"]:
        if fact["doc_id"] == doc["id"] and fact["quote"] in where:
            p = where[fact["quote"]]
            fact.update(passage=p["n"], page=p["page"], doc_version=doc["version"], check=None)
    for note in ws["annotations"]:
        if note["doc_id"] == doc["id"] and note["quote"] in where:
            note.update(passage=where[note["quote"]]["n"], page=where[note["quote"]]["page"], doc_version=doc["version"])


@router.post("/matters/{matter_id}/documents", status_code=201)
async def upload_document(matter_id: str, file: UploadFile = File(...), kind: Kind = Form("document"),
                          replaces: Optional[str] = Form(None), lang: Lang = Form("en"), section: Section = Form("documents"),
                          user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Take a file: keep the original and the text in it. Pages that are pictures
    are listed in to_scan, and the app then calls /read until none are left."""
    _, ws = await _load(matter_id, user, write=True)  # refuse strangers before reading the file
    _check_rev(ws, rev)
    if replaces:
        _item(ws["documents"], replaces, "Document")
    data = await file.read(reading.MAX_BYTES + 1)
    name = (file.filename or "Document").replace("\\", "/").rsplit("/", 1)[-1].strip()[:200] or "Document"
    try:
        result = await run_in_threadpool(reading.read_file, name, data)
    except reading.CannotRead as exc:
        raise HTTPException(400, str(exc))
    kept = await _keep_file(user, matter_id, name, data)
    if not kept and result["status"] == "unreadable" and not reading.can_scan(name, data):
        raise HTTPException(503, "The recording could not be stored. Nothing was added. Try again.")
    if reading.can_scan(name, data) and ocr.available(lang):
        result["to_scan"] = result["unread_pages"]
        if not kept and result["to_scan"]:  # there will be no file to come back to
            async with _one_scan:
                got = await run_in_threadpool(ocr.read_some, data, result["to_scan"], lang)
            _add_scanned(result, got)
            result["to_scan"] = []
    extra = {"file": kept, "file_sha": reading.sha(data), "file_bytes": len(data), "lang": lang}
    if not replaces:
        extra["section"] = section
    try:
        return await _store(matter_id, user, rev, doc_id=replaces, title=name, kind=kind, result=result, source="file", extra=extra)
    except HTTPException:
        if kept:
            await _erase_files([kept["path"]])
        raise


def _add_scanned(doc: dict, got: dict[int, tuple[Optional[str], bool]]) -> None:
    """Put newly read pages into a document. A page with no text stays unread."""
    texts = {page: text for page, (text, _) in got.items() if text}
    doc["passages"] = reading.add_pages(doc["passages"], texts)
    doc["to_scan"] = [p for p in doc["to_scan"] if p not in got]
    doc["scanned_pages"] = sorted({*doc.get("scanned_pages", []), *texts})
    doc["weak_pages"] = sorted(({*doc.get("weak_pages", [])} - set(got)) | {p for p in texts if got[p][1]})
    doc["unread_pages"] = [p for p in doc["unread_pages"] if p not in texts]
    doc["pages_read"] = doc["pages_total"] - len(doc["unread_pages"])
    doc["status"] = reading.status_of(doc["pages_total"], doc["unread_pages"])


@router.post("/matters/{matter_id}/documents/{doc_id}/read")
async def read_scan(matter_id: str, doc_id: str, body: ReadIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Read the next pages of a scan or photo, for about ten seconds. With
    `again`, start over, for example in another language."""
    _, ws = await _load(matter_id, user, write=True)
    _check_rev(ws, rev)
    doc = _item(ws["documents"], doc_id, "Document")
    lang = body.lang or doc.get("lang") or "en"
    if not ocr.available(lang):
        raise HTTPException(503, "Reading scans in this language is not set up on this server yet. You can type the text.")
    pages = doc.get("to_scan", [])
    if body.again:
        if doc["source"] != "file":
            raise HTTPException(409, "This text was typed. Add the file again to read it as a scan.")
        pages = sorted({*doc["unread_pages"], *doc.get("scanned_pages", [])})
    if not pages:
        raise HTTPException(409, "Every page of this document has been read.")
    data = await _original(doc)
    if not reading.can_scan(doc["file"]["name"], data):
        raise HTTPException(409, "This file is a recording. Describe what it shows, or type what is said.")
    async with _one_scan:
        got = await run_in_threadpool(ocr.read_some, data, pages, lang)
    result = {k: doc.get(k, []) for k in ("pages_total", "unread_pages", "scanned_pages", "weak_pages")}
    result |= {"to_scan": pages, "passages": await _passages(doc)}
    _add_scanned(result, got)
    return await _store(matter_id, user, rev, doc_id=doc_id, title="", kind="", result=result, source="file",
                        extra={"lang": lang}, new_version=body.again, action="document.scan")


@router.get("/matters/{matter_id}/documents/{doc_id}/file")
async def open_file(matter_id: str, doc_id: str, user: dict = Depends(_advocate)):
    _, ws = await _load(matter_id, user)
    doc = _item(ws["documents"], doc_id, "Document")
    data = await _original(doc)
    return Response(data, media_type=doc["file"]["type"], headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(doc['file']['name'], safe='')}",
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.post("/matters/{matter_id}/documents/text", status_code=201)
async def type_document(matter_id: str, body: TextDocIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    return await _typed(matter_id, user, rev, None, body.title.strip(), body.kind, body.text)


@router.put("/matters/{matter_id}/documents/{doc_id}/text")
async def retype_document(matter_id: str, doc_id: str, body: DocTextIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Correct what was read, or type out a scan. This makes a new version."""
    return await _typed(matter_id, user, rev, doc_id, "", "document", body.text)


_DESCRIBED = "Described by the advocate: "


async def _typed(matter_id, user, rev, doc_id, title, kind, text) -> dict:
    if not text.strip():
        raise HTTPException(400, "Type or paste the text first.")
    text = text.strip()
    if doc_id:
        _, ws = await _load(matter_id, user, write=True)
        if _item(ws["documents"], doc_id, "Document")["kind"] == "evidence" and not text.startswith(_DESCRIBED):
            text = _DESCRIBED + text  # these are the advocate's words, not the exhibit's
    return await _store(matter_id, user, rev, doc_id=doc_id, title=title, kind=kind,
                        result=reading.summarise([text]), source="typed")


@router.patch("/matters/{matter_id}/documents/{doc_id}")
async def edit_document(matter_id: str, doc_id: str, body: DocPatch, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        doc = _item(ws["documents"], doc_id, "Document")
        if body.title is not None:
            doc["title"] = body.title.strip() or doc["title"]
        if body.kind is not None:
            doc["kind"] = body.kind
        if body.included is not None:
            if not body.included and not (body.exclude_reason or "").strip():
                raise HTTPException(400, "Say why this document is left out.")
            doc["included"] = body.included
            doc["exclude_reason"] = None if body.included else body.exclude_reason.strip()
        if body.acknowledged is not None:
            if body.acknowledged and doc["status"] == "unreadable":
                raise HTTPException(400, "There is no text to confirm in this document.")
            doc["ack"] = {"sha": doc["text_sha"], "by": user["id"], "at": w.now()} if body.acknowledged else None
    return await _change(matter_id, user, rev, "document.edit", edit)


@router.delete("/matters/{matter_id}/documents/{doc_id}")
async def delete_document(matter_id: str, doc_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    paths: list[str] = []

    def edit(ws: dict) -> None:
        doc = _item(ws["documents"], doc_id, "Document")
        paths.extend([doc["file"]["path"]] if doc.get("file") else [])
        used = sum(f["doc_id"] == doc_id for f in ws["facts"]) + sum(o["doc_id"] == doc_id for o in ws["orders"])
        if used:
            raise HTTPException(409, "Facts or tasks rely on this document. Remove them first, or leave the document out with a reason.")
        ws["documents"] = [d for d in ws["documents"] if d["id"] != doc_id]
        ws["annotations"] = [a for a in ws["annotations"] if a["doc_id"] != doc_id]
        ws["contracts"].pop(doc_id, None)
    out = await _change(matter_id, user, rev, "document.delete", edit)
    await db.st_passages.delete_many({"matter_id": matter_id, "doc_id": doc_id})
    await _erase_files(paths)
    return out


@router.get("/matters/{matter_id}/documents/{doc_id}/passages")
async def get_passages(matter_id: str, doc_id: str, user: dict = Depends(_advocate)):
    _, ws = await _load(matter_id, user)
    doc = _item(ws["documents"], doc_id, "Document")
    return {"doc_id": doc_id, "version": doc["version"], "passages": await _passages(doc)}


# ── 3. Facts and conflicts ───────────────────────────────────────────────────

class FactIn(BaseModel):
    text: str = Field(..., min_length=3, max_length=2000)
    doc_id: Optional[str] = None
    passage: Optional[int] = Field(None, ge=1)
    topic: Optional[str] = Field(None, max_length=120)


class PositionIn(BaseModel):
    topic: str = Field(..., min_length=1, max_length=120)
    fact_id: Optional[str] = None  # None: leave it open, and say so
    reason: str = Field(..., min_length=3, max_length=1000)


@router.get("/matters/{matter_id}/suggestions/facts")
async def fact_suggestions(matter_id: str, user: dict = Depends(_advocate)):
    """Sentences with a date or an amount that are not facts yet."""
    _, ws = await _load(matter_id, user)
    used = {f["text"] for f in ws["facts"]}
    out = []
    for doc in ws["documents"]:
        if doc["included"] and doc["kind"] != "judgment":
            found = await run_in_threadpool(reading.suggest_facts, await _passages(doc))
            out += [{**s, "doc_id": doc["id"], "doc_title": doc["title"]} for s in found if s["text"] not in used]
    return out[:120]


async def _fact_fields(ws: dict, body: FactIn) -> dict:
    link = {"doc_id": None, "doc_version": None, "passage": None, "page": None, "quote": ""}
    if body.doc_id:
        doc = _item(ws["documents"], body.doc_id, "Document")
        if not body.passage:
            raise HTTPException(400, "Choose the paragraph this fact comes from.")
        p = await _passage(doc, body.passage)
        link = {"doc_id": doc["id"], "doc_version": doc["version"], "passage": p["n"], "page": p["page"], "quote": p["text"]}
    return {"text": body.text.strip(), "topic": (body.topic or "").strip() or None, **link}


@router.post("/matters/{matter_id}/facts", status_code=201)
async def add_fact(matter_id: str, body: FactIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    _, ws = await _load(matter_id, user, write=True)
    fields = await _fact_fields(ws, body)

    def edit(ws: dict) -> None:
        _room(ws["facts"], "facts")
        ws["facts"].append({"id": str(uuid.uuid4()), **fields, "check": None, "created_at": w.now()})
    return await _change(matter_id, user, rev, "fact.add", edit)


@router.put("/matters/{matter_id}/facts/{fact_id}")
async def edit_fact(matter_id: str, fact_id: str, body: FactIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    _, ws = await _load(matter_id, user, write=True)
    fields = await _fact_fields(ws, body)
    return await _change(matter_id, user, rev, "fact.edit",
                         lambda ws: _item(ws["facts"], fact_id, "Fact").update(fields))


@router.post("/matters/{matter_id}/facts/{fact_id}/check")
async def check_fact(matter_id: str, fact_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """The advocate says the paragraph supports the fact. Dates and amounts are
    compared first. Matching figures alone never mark a fact as checked."""
    def edit(ws: dict) -> None:
        fact = _item(ws["facts"], fact_id, "Fact")
        state = w.fact_state(ws, fact)
        if state == "mismatch":
            missing = ", ".join(reading.missing_from_source(fact["text"], fact["quote"]))
            raise HTTPException(409, f"The source does not say {missing}. Correct the fact, or choose another paragraph.")
        if state in ("client", "excluded", "source_changed"):
            raise HTTPException(409, {
                "client": "This is the client's own account. Link it to a document to check it.",
                "excluded": "The source document is left out of this matter.",
                "source_changed": "The document changed and this paragraph is no longer in it. Choose the paragraph again.",
            }[state])
        fact["check"] = {"sha": w.fact_sha(ws, fact), "by": user["id"], "by_name": _name(user), "at": w.now()}
    return await _change(matter_id, user, rev, "fact.check", edit)


@router.delete("/matters/{matter_id}/facts/{fact_id}")
async def delete_fact(matter_id: str, fact_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        _item(ws["facts"], fact_id, "Fact")
        ws["facts"] = [f for f in ws["facts"] if f["id"] != fact_id]
    return await _change(matter_id, user, rev, "fact.delete", edit)


@router.post("/matters/{matter_id}/positions")
async def record_position(matter_id: str, body: PositionIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        clash = next((c for c in w.conflicts(ws) if c["topic"] == body.topic), None)
        if not clash:
            raise HTTPException(409, "The records on this point no longer disagree.")
        if body.fact_id and body.fact_id not in clash["fact_ids"]:
            raise HTTPException(400, "Choose one of the records that disagree.")
        ws["positions"].setdefault(w.topic_key(body.topic), []).append({
            "fact_id": body.fact_id, "reason": body.reason.strip(), "by_name": _name(user), "at": w.now(),
            "sha": w.position_sha(ws, body.topic)})
    return await _change(matter_id, user, rev, "position.record", edit)


# ── 4. Research ──────────────────────────────────────────────────────────────

class ScopeIn(BaseModel):
    issues: List[str] = Field(default_factory=list, max_length=_LIMITS["issues"])
    scope_note: str = Field("", max_length=4000)
    gaps_note: str = Field("", max_length=4000)


class SearchIn(BaseModel):
    query: str = Field(..., min_length=3, max_length=500)


class AuthorityIn(BaseModel):
    kind: Literal["statute", "judgment", "other"] = "statute"
    citation: str = Field(..., min_length=3, max_length=400)
    proposition: str = Field(..., min_length=3, max_length=2000)
    stance: Literal["for", "against"] = "for"
    act_name: Optional[str] = Field(None, max_length=300)
    source_url: Optional[str] = Field(None, max_length=500)
    quote: str = Field("", max_length=6000)
    note: str = Field("", max_length=2000)


class ChecksIn(BaseModel):
    checks: dict[Literal["exists", "quote", "supports", "in_force", "treatment"], Literal["yes", "no", "not_checked"]]
    note: Optional[str] = Field(None, max_length=2000)


def _date_warning(act_name: Optional[str], incident: Optional[str]) -> Optional[str]:
    """Compare the incident date with the dates in DHARA's law-status register."""
    from engine.law_status_guard import _match_provision_to_registry

    record = _match_provision_to_registry({"act_name": act_name}) if act_name else None
    if not record:
        return None
    if not incident:
        return "The incident date is not confirmed, so check whether this law was in force then."
    start, end = record.effective_from, record.effective_to
    if start and incident < start:
        return f"This law started on {reading.nice_date(start)}, after the incident. Check which earlier law applies, and the transition rules."
    if end and incident > end:
        return f"This law ended on {reading.nice_date(end)}, before the incident. Check the law that replaced it, and the transition rules."
    return None


_SECTION = re.compile(r"\b(?:sections?|sec|s|articles?|art)\b\.?\s*(\d+[A-Za-z]{0,3})\b", re.I)


async def _named_section(query: str, places: list[str]) -> list[dict]:
    """The section the advocate named, such as "section 55 Sale of Goods Act":
    same number, and every word of the Act's name."""
    from corpus_db import _judicial_flag, _shape

    number = _SECTION.search(query)
    if not number:
        return []
    rest = query[:number.start()] + " " + query[number.end():]
    words = [x for x in re.findall(r"[a-z0-9]+", rest.lower()) if x not in ("of", "the", "act", "and", "in", "under")]
    if not words:
        return []
    rows = await corpus_db.legal_sections.find({
        "section_number": number.group(1).upper(), "jurisdiction": {"$in": places},
        "$and": [{"act_name": {"$regex": rf"\b{x}\b", "$options": "i"}} for x in words],
    }).to_list(20)
    rows.sort(key=lambda r: len(r["act_name"]))  # the Act itself before Acts that amend or extend it
    return [_shape(r, 0.0, await _judicial_flag(corpus_db, r["act_name"], r["section_number"]), is_anchored=True) for r in rows[:3]]


def _plain_state(name: Optional[str]) -> str:
    """The app says "Delhi (NCT)" and "Jammu & Kashmir"; the library says "Delhi" and "Jammu and Kashmir"."""
    return re.sub(r"\s*\(.*\)", "", name or "").replace("&", "and").strip().lower()


@router.put("/matters/{matter_id}/research")
async def save_scope(matter_id: str, body: ScopeIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        old = {i["text"]: i for i in ws["research"]["issues"]}
        texts = list(dict.fromkeys(t.strip()[:1000] for t in body.issues if t.strip()))
        ws["research"]["issues"] = [old.get(t) or {"id": str(uuid.uuid4()), "text": t} for t in texts]
        ws["research"]["scope_note"] = body.scope_note.strip()
        ws["research"]["gaps_note"] = body.gaps_note.strip()
    return await _change(matter_id, user, rev, "research.save", edit)


@router.post("/matters/{matter_id}/research/search")
async def search_law(matter_id: str, body: SearchIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Search DHARA's own library of Acts. The three outcomes are kept apart:
    results, nothing found, and the search did not work."""
    from corpus_db import STATE_CODE_TO_JURISDICTION, retrieve_db

    _, ws = await _load(matter_id, user, write=True)
    _check_rev(ws, rev)
    ins = ws["instructions"]
    state_code = next((code for code, name in STATE_CODE_TO_JURISDICTION.items()
                       if name.lower() == _plain_state(ins.get("state"))), None)
    try:
        places = ["CENTRAL"] + ([STATE_CODE_TO_JURISDICTION[state_code]] if state_code else [])
        named = await _named_section(body.query, places)
        found = await retrieve_db(corpus_db, body.query.strip(), state_code, limit=8)
        # A bare section number can match another state's Act, so keep to the places searched.
        hits = named + [h for h in found if h["jurisdiction"] in places
                        and all((h["act_name"], h["section_number"]) != (n["act_name"], n["section_number"]) for n in named)]
        hits, outcome = hits[:8], "empty"
        if hits:
            outcome = "results"
        elif not await corpus_db.legal_sections.find_one({}, {"_id": 1}):
            outcome = "error"  # the library itself is not there
    except Exception as exc:
        logger.warning("[studio] law search failed: %s", type(exc).__name__)
        hits, outcome = [], "error"
    results = [{
        "act_name": h["act_name"], "section": h["section_number"], "heading": h["section_heading"],
        "text": (h["section_text"] or "")[:3000], "source_url": h["source_url"], "jurisdiction": h["jurisdiction"],
        "warning": h["dead_warning"] or h["judicial_flag"],
        "date_warning": _date_warning(h["act_name"], ins.get("incident_date")),
    } for h in hits]
    run = {"id": str(uuid.uuid4()), "query": body.query.strip(), "at": w.now(), "outcome": outcome, "count": len(results),
           "searched": ["Central Acts"] + ([ins["state"]] if state_code else []), "incident_date": ins.get("incident_date")}

    def edit(ws: dict) -> None:
        ws["research"]["runs"] = (ws["research"]["runs"] + [run])[-100:]
    view = await _change(matter_id, user, rev, "research.search", edit)
    return {"matter": view, "run": run, "results": results}


@router.post("/matters/{matter_id}/authorities", status_code=201)
async def add_authority(matter_id: str, body: AuthorityIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    if body.source_url and not body.source_url.startswith(("https://", "http://")):
        raise HTTPException(400, "The link must start with https://")

    def edit(ws: dict) -> None:
        _room(ws["research"]["authorities"], "authorities")
        ws["research"]["authorities"].append({
            "id": str(uuid.uuid4()), **body.model_dump(), "checks": dict.fromkeys(w.AUTHORITY_CHECKS, "not_checked"),
            "date_warning": _date_warning(body.act_name, ws["instructions"].get("incident_date")), "added_at": w.now()})
    return await _change(matter_id, user, rev, "authority.add", edit)


@router.put("/matters/{matter_id}/authorities/{authority_id}/checks")
async def check_authority(matter_id: str, authority_id: str, body: ChecksIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        a = _item(ws["research"]["authorities"], authority_id, "Authority")
        a["checks"].update(body.checks)
        if body.note is not None:
            a["note"] = body.note.strip()
        a["checked_by"], a["checked_at"] = _name(user), w.now()
    return await _change(matter_id, user, rev, "authority.check", edit)


@router.delete("/matters/{matter_id}/authorities/{authority_id}")
async def delete_authority(matter_id: str, authority_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        r = ws["research"]
        _item(r["authorities"], authority_id, "Authority")
        r["authorities"] = [a for a in r["authorities"] if a["id"] != authority_id]
    return await _change(matter_id, user, rev, "authority.delete", edit)


# ── 4b. Ask the judgments ────────────────────────────────────────────────────

class QuestionIn(BaseModel):
    question: str = Field(..., min_length=10, max_length=1000)
    use_ai: bool = False


_ANSWER_SECONDS = 300
_answering: set[asyncio.Task] = set()  # asyncio keeps only a weak reference to a task


def _answer_view(a: dict) -> dict:
    """A question whose server stopped half way must not look as if it still runs."""
    if a["stage"] not in ("done", "failed") and w.seconds_since(a["at"]) > _ANSWER_SECONDS + 30:
        a = {**a, "stage": "failed", "error": "This took too long and was stopped. Ask again."}
    return a


@router.get("/matters/{matter_id}/questions")
async def list_questions(matter_id: str, user: dict = Depends(_advocate)):
    await _load(matter_id, user)
    rows = await db.st_answers.find({"matter_id": matter_id}, {"_id": 0}).sort("at", -1).to_list(30)
    on = await judgment_search.ready(corpus_db)
    return {"ready": on, "ai": on and legal_answer.ai_ready(), "place": legal_answer.place(), "items": [_answer_view(a) for a in rows]}


@router.post("/matters/{matter_id}/questions", status_code=202)
async def ask_judgments(matter_id: str, body: QuestionIn, user: dict = Depends(_advocate)):
    """Start a search of the judgments. The answer is collected with the GET below,
    because it can take a minute. Nothing in the matter's file changes, so no revision is needed."""
    _, ws = await _load(matter_id, user, write=True)
    await _case_list()
    if not await judgment_search.ready(corpus_db):
        raise HTTPException(503, "The judgments are not loaded for searching yet.")
    if body.use_ai and not legal_answer.ai_ready():
        raise HTTPException(503, "AI answers are not switched on. You can still search the judgments.")
    running = await db.st_answers.find({"matter_id": matter_id, "stage": {"$nin": ["done", "failed"]}}, {"_id": 0}).to_list(5)
    if any(_answer_view(a)["stage"] != "failed" for a in running):
        raise HTTPException(409, "DHARA is still working on the last question. Wait for it to finish.")
    if body.use_ai:
        await meter_llm_use(user, "studio_research")
    ins = ws["instructions"]
    asked = legal_answer.without_names(body.question.strip(), ins.get("client") or "", ins.get("opponent") or "")
    answer = {"id": str(uuid.uuid4()), "matter_id": matter_id, "owner_id": ws["owner_id"], "question": body.question.strip(),
              "asked": asked, "use_ai": body.use_ai, "stage": "search", "error": None, "result": None, "at": w.now()}
    await db.st_answers.insert_one(dict(answer))
    await _audit(matter_id, user, "judgments.ask" if body.use_ai else "judgments.search", ws["rev"])
    task = asyncio.create_task(_answer(answer))
    _answering.add(task)
    task.add_done_callback(_answering.discard)
    return answer


async def _answer(a: dict) -> None:
    async def put(**fields) -> None:
        await db.st_answers.update_one({"id": a["id"]}, {"$set": fields})  # no upsert: it may have been deleted

    async def step(stage: str) -> None:
        await put(stage=stage)
    try:
        result = await asyncio.wait_for(legal_answer.research(corpus_db, a["asked"], a["use_ai"], step), _ANSWER_SECONDS)
        await put(stage="done", result=result)
        # Not a change to the file: it only corrects the note that judgments were never searched.
        await db.st_workspaces.update_one({"matter_id": a["matter_id"]}, {"$inc": {"judgment_searches": 1}})
    except (legal_answer.AnswerFailed, case_law.NotReady) as exc:
        await put(stage="failed", error=str(exc))
    except asyncio.TimeoutError:
        await put(stage="failed", error="This took too long and was stopped. Ask again.")
    except Exception as exc:
        logger.exception("[studio] judgment question failed: %s", type(exc).__name__)
        await put(stage="failed", error="Something went wrong. This is not an empty result. Ask again.")


@router.get("/matters/{matter_id}/questions/{question_id}")
async def get_question(matter_id: str, question_id: str, user: dict = Depends(_advocate)):
    await _load(matter_id, user)
    a = await db.st_answers.find_one({"matter_id": matter_id, "id": question_id}, {"_id": 0})
    if not a:
        raise HTTPException(404, "Question not found.")
    return _answer_view(a)


@router.delete("/matters/{matter_id}/questions/{question_id}")
async def delete_question(matter_id: str, question_id: str, user: dict = Depends(_advocate)):
    _, ws = await _load(matter_id, user, write=True)
    if (await db.st_answers.delete_one({"matter_id": matter_id, "id": question_id})).deleted_count:
        await _audit(matter_id, user, "judgments.delete", ws["rev"])
    return {"ok": True}


# ── 5. Draft ─────────────────────────────────────────────────────────────────

class DraftIn(BaseModel):
    text: str = Field(..., max_length=200_000)


@router.post("/matters/{matter_id}/draft/build")
async def build_draft(matter_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Build the memorandum from the file as it is now. Edited text is kept as
    the previous draft, never thrown away."""
    matter, ws = await _load(matter_id, user, write=True)
    _check_rev(ws, rev)
    old = ws["draft"]
    ws["draft"] = {
        "text": w.build_memo(ws, matter["title"]), "built_from": w.parts(ws), "built_at": w.now(), "edited_at": None,
        "previous": old["text"] if old and old["edited_at"] else old["previous"] if old else None,
    }
    return await _save(ws, matter, user, rev, "draft.build")


@router.put("/matters/{matter_id}/draft")
async def save_draft(matter_id: str, body: DraftIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        if not ws["draft"]:
            raise HTTPException(409, "Build the memorandum first.")
        ws["draft"].update(text=body.text, edited_at=w.now())
    return await _change(matter_id, user, rev, "draft.save", edit)


# ── Case citations ───────────────────────────────────────────────────────────
# The owner and the reviewers may both do these. DHARA looks a case up and compares
# the words; only an advocate can record that it was verified, under their own name.

class CitationIn(BaseModel):
    quotes: Optional[List[str]] = Field(None, max_length=8)
    case_id: Optional[str] = Field(None, max_length=100)


class CompareIn(BaseModel):
    doc_id: Optional[str] = None


class VerifyIn(BaseModel):
    decision: Literal["verified", "rejected"]
    how: Optional[Literal["court_site", "certified_copy", "law_report", "paid_service"]] = None
    exists: bool = False
    quote: bool = False
    supports: bool = False
    treatment: bool = False
    note: str = Field("", max_length=2000)


def _quote(text: str, added: bool = False) -> dict:
    return {"text": text, "added": added, "result": None, "page": None, "source": "", "differences": [], "against": None}


async def _case_list() -> dict:
    try:
        return await case_law.ready(corpus_db)
    except case_law.NotReady as exc:
        raise HTTPException(503, str(exc))


@router.post("/matters/{matter_id}/citations/run")
async def check_citations(matter_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Find every cited case and look it up. What advocates recorded stays, and
    counts only while the citation, the case found and the quoted words are the same."""
    matter, ws = await _load(matter_id, user)
    _check_rev(ws, rev)
    head = await _case_list()
    texts = {d["id"]: await _passages(d) for d in ws["documents"] if d["included"] and d["kind"] != "judgment"}
    names = w.own_names(ws, matter["title"])
    found, more = await run_in_threadpool(citations.gather, w.citation_places(ws, texts), names)
    old = {c["id"]: c for c in w.citation_items(ws)}
    items = []
    for c in found:
        before = old.get(c["id"], {})
        kept = {q["text"]: q for q in before.get("quotes", [])}
        dropped = before.get("dropped", [])
        texts_now = list(dict.fromkeys([q for q in c["quotes"] if q not in dropped] + [t for t, q in kept.items() if q["added"]]))[:8]
        c["quotes"] = [kept.get(t) or _quote(t) for t in texts_now]
        same = before and before["name"] == c["name"] and [r["key"] for r in before["refs"]] == [r["key"] for r in c["refs"]]
        if same and before["status"] == "chosen":
            c.update(status="chosen", was=before["was"], case=before["case"], candidates=before["candidates"])
        else:
            c.update(await case_law.look_up(corpus_db, c))
            if (c["case"] or {}).get("id") != (before.get("case") or {}).get("id"):
                c["quotes"] = [q if (q["against"] or "").startswith("doc:") else _quote(q["text"], q["added"]) for q in c["quotes"]]
        items.append({**c, "dropped": dropped, "check": before.get("check")})
    ws["citations"] = {"items": items, "more": more, "at": w.now(), "own_names": names, "sources": w.citation_sources(ws),
                       "list": {k: head[k] for k in ("count", "last_decided", "version")}}
    return await _save(ws, matter, user, rev, "citation.run")


async def _citation(matter_id: str, citation_id: str, user: dict, rev: int) -> tuple[dict, dict, dict]:
    matter, ws = await _load(matter_id, user)
    _check_rev(ws, rev)
    return matter, ws, _item(w.citation_items(ws), citation_id, "Citation")


@router.put("/matters/{matter_id}/citations/{citation_id}")
async def edit_citation(matter_id: str, citation_id: str, body: CitationIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Choose which real case is meant, or set the words quoted from it."""
    matter, ws, c = await _citation(matter_id, citation_id, user, rev)
    if body.case_id is not None:
        if body.case_id not in [x["id"] for x in c["candidates"]]:
            raise HTTPException(400, "Choose one of the cases shown.")
        c["was"] = c.get("was") or c["status"]  # the citation as written may still be wrong
        c["case"], c["status"] = await case_law.get(corpus_db, body.case_id), "chosen"
        c["quotes"] = [_quote(q["text"], q["added"]) for q in c["quotes"]]
    if body.quotes is not None:
        kept = {q["text"]: q for q in c["quotes"]}
        wanted = list(dict.fromkeys(t.strip()[:6000] for t in body.quotes if t.strip()))
        c["dropped"] = list(dict.fromkeys(c["dropped"] + [t for t, q in kept.items() if t not in wanted and not q["added"]]))[-20:]
        c["dropped"] = [t for t in c["dropped"] if t not in wanted]
        c["quotes"] = [kept.get(t) or _quote(t, True) for t in wanted]
    return await _save(ws, matter, user, rev, "citation.edit")


@router.post("/matters/{matter_id}/citations/{citation_id}/compare")
async def compare_quotes(matter_id: str, citation_id: str, body: CompareIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Compare the quoted words with the official report, or with a judgment attached to this matter."""
    matter, ws, c = await _citation(matter_id, citation_id, user, rev)
    if not c["quotes"]:
        raise HTTPException(400, "Add the words that are quoted first.")
    if body.doc_id:
        doc = _item(ws["documents"], body.doc_id, "Document")
        pages: dict[int, str] = {}
        for p in await _passages(doc):
            pages[p["page"]] = pages.get(p["page"], "") + p["text"] + "\n"
        if not pages:
            raise HTTPException(400, "This document has no text yet.")
        source, against = [pages.get(n, "") for n in range(1, max(pages) + 1)], f"doc:{doc['id']}:{doc['text_sha'][:16]}"
        label = doc["title"]
    else:
        if not c["case"]:
            raise HTTPException(400, "DHARA has no copy of this judgment. Attach the judgment in Documents, then compare with it.")
        try:
            source = await case_law.judgment_pages(corpus_db, c["case"]["id"])
        except case_law.NotReady as exc:
            raise HTTPException(503, str(exc))
        against, label = f"case:{c['case']['id']}", "the official report"
    for q in c["quotes"]:
        q.update(await run_in_threadpool(citations.compare_quote, q["text"], source), against=against, against_name=label)
    return await _save(ws, matter, user, rev, "citation.compare")


@router.post("/matters/{matter_id}/citations/{citation_id}/verify")
async def verify_citation(matter_id: str, citation_id: str, body: VerifyIn, user: dict = Depends(_verified), rev: int = Depends(_rev)):
    """An advocate records, under their own name, that they opened the judgment and checked it."""
    matter, ws, c = await _citation(matter_id, citation_id, user, rev)
    note = body.note.strip()
    if body.decision == "rejected":
        if len(note) < 5:
            raise HTTPException(400, "Say why this case will not be relied on.")
    else:
        if not (body.how and body.exists and body.supports and (body.quote or not c["quotes"])):
            raise HTTPException(400, "Open the judgment, tick each check, and say where you opened it.")
        doubtful = not w.looked_up_well(c) or any(q["result"] != "exact" for q in c["quotes"])
        if doubtful and len(note) < 5:
            raise HTTPException(400, "DHARA could not confirm all of this. Write a short note on what you found in the judgment.")
    profile = await db.advocate_profiles.find_one({"user_id": user["id"]}) or {}
    c["check"] = {
        **body.model_dump(exclude={"quote", "note"}), "quote": body.quote if c["quotes"] else None, "note": note,
        "by": user["id"], "by_name": _name(user), "bar_number": profile.get("bar_council_number"), "at": w.now(), "sha": w.citation_sha(c)}
    return await _save(ws, matter, user, rev, f"citation.{body.decision}")


@router.delete("/matters/{matter_id}/citations/{citation_id}/verify")
async def withdraw_check(matter_id: str, citation_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    matter, ws, c = await _citation(matter_id, citation_id, user, rev)
    c["check"] = None
    return await _save(ws, matter, user, rev, "citation.withdraw")


# ── 6. Review and export ─────────────────────────────────────────────────────

class ReviewIn(BaseModel):
    note: str = Field("", max_length=2000)
    gaps_seen: bool = False


@router.post("/matters/{matter_id}/review")
async def record_review(matter_id: str, body: ReviewIn, user: dict = Depends(_verified), rev: int = Depends(_rev)):
    """A second advocate, signed in as themselves, reviews this exact revision."""
    matter, ws = await _load(matter_id, user)
    _check_rev(ws, rev)
    if ws["owner_id"] == user["id"]:
        raise HTTPException(403, "A different advocate has to review this file. Add one as a reviewer.")
    if left := w.blockers(ws):
        raise HTTPException(409, f"Not ready for review. {left[0]['text']}")
    if not body.gaps_seen:
        raise HTTPException(400, "Confirm that you have read what is still unknown.")
    ws["review"] = {"by": user["id"], "by_name": _name(user), "at": w.now(), "note": body.note.strip(), "parts": w.parts(ws)}
    return await _save(ws, matter, user, rev, "review.record")


@router.get("/matters/{matter_id}/export")
async def export_matter(matter_id: str, user: dict = Depends(_verified)):
    """The bundle. It says WORKING COPY unless the review is current."""
    matter, ws = await _load(matter_id, user)
    if not ws["draft"]:
        raise HTTPException(409, "Build the memorandum first.")
    if w.draft_state(ws)["stale"]:
        raise HTTPException(409, "The file changed after the memorandum was built. Build it again before exporting.")
    texts = {d["id"]: await _passages(d) for d in ws["documents"] if d["included"]}
    data = await run_in_threadpool(export.matter_bundle, ws, matter["title"], texts,
                                   await _originals([d for d in ws["documents"] if d["included"]]))
    # The file may have changed while the bundle was being put together.
    if not await db.st_workspaces.find_one({"matter_id": matter_id, "rev": ws["rev"]}, {"_id": 1}):
        raise HTTPException(409, "This matter was changed while the export was being made. Try again.")
    await _audit(matter_id, user, "export", ws["rev"])
    return _file(data, f"DHARA_matter_{matter_id[:8]}_rev{ws['rev']}.zip")


# ── Orders, tasks and the diary ──────────────────────────────────────────────

class OrderIn(BaseModel):
    doc_id: str
    passage: int = Field(..., ge=1)
    text: str = Field(..., min_length=5, max_length=2000)
    interval: Optional[str] = Field(None, max_length=100)
    party: Optional[str] = Field(None, max_length=200)


class TaskIn(BaseModel):
    party: str = Field(..., min_length=2, max_length=200)
    received_date: str
    title: str = Field(..., min_length=3, max_length=300)
    owner: str = Field(..., min_length=2, max_length=120)
    task_date: str


class HearingIn(BaseModel):
    date: str
    court: str = Field(..., min_length=2, max_length=200)
    purpose: str = Field("", max_length=300)


@router.get("/matters/{matter_id}/suggestions/orders")
async def order_suggestions(matter_id: str, user: dict = Depends(_advocate)):
    _, ws = await _load(matter_id, user)
    used = {(o["doc_id"], o["text"]) for o in ws["orders"]}
    out = []
    for doc in ws["documents"]:
        if doc["included"] and doc["kind"] == "order":
            found = await run_in_threadpool(reading.suggest_directions, await _passages(doc))
            out += [{**s, "doc_id": doc["id"], "doc_title": doc["title"]} for s in found if (doc["id"], s["text"]) not in used]
    return out[:100]


@router.post("/matters/{matter_id}/orders", status_code=201)
async def add_order(matter_id: str, body: OrderIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    _, ws = await _load(matter_id, user, write=True)
    doc = _item(ws["documents"], body.doc_id, "Document")
    p = await _passage(doc, body.passage)
    if re.sub(r"\s+", " ", body.text).strip() not in p["text"]:
        raise HTTPException(400, "Use the exact words of the order.")

    def edit(ws: dict) -> None:
        _room(ws["orders"], "orders")
        ws["orders"].append({"id": str(uuid.uuid4()), "doc_id": doc["id"], "passage": p["n"], "page": p["page"],
                             "text": re.sub(r"\s+", " ", body.text).strip(), "interval": body.interval,
                             "suggested_party": body.party, "party": None, "received_date": None, "task": None})
    return await _change(matter_id, user, rev, "order.add", edit)


@router.post("/matters/{matter_id}/orders/{order_id}/task")
async def confirm_task(matter_id: str, order_id: str, body: TaskIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """The advocate confirms who must act, when the order was received and when to
    do the work. No legal deadline is ever worked out here."""
    received, day = _iso(body.received_date, "The date received"), _iso(body.task_date, "The task date")
    if not received or not day:
        raise HTTPException(400, "Add the date received and the task date.")
    if received > date.today().isoformat():
        raise HTTPException(400, "The date received is in the future.")
    if day < received:
        raise HTTPException(400, "The task date is before the order was received.")

    def edit(ws: dict) -> None:
        order = _item(ws["orders"], order_id, "Direction")
        order["party"], order["received_date"] = body.party.strip(), received
        order["task"] = {"title": body.title.strip(), "owner": body.owner.strip(), "date": day, "legal_deadline": None,
                         "confirmed_by": _name(user), "confirmed_at": w.now(), "done_at": None, "sha": w.order_sha(ws, order)}
    return await _change(matter_id, user, rev, "task.confirm", edit)


@router.post("/matters/{matter_id}/orders/{order_id}/done")
async def finish_task(matter_id: str, order_id: str, done: bool = True, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        order = _item(ws["orders"], order_id, "Direction")
        if not order["task"]:
            raise HTTPException(409, "Confirm the task first.")
        order["task"]["done_at"] = w.now() if done else None
    return await _change(matter_id, user, rev, "task.done" if done else "task.reopen", edit)


@router.delete("/matters/{matter_id}/orders/{order_id}")
async def delete_order(matter_id: str, order_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        _item(ws["orders"], order_id, "Direction")
        ws["orders"] = [o for o in ws["orders"] if o["id"] != order_id]
    return await _change(matter_id, user, rev, "order.delete", edit)


@router.post("/matters/{matter_id}/hearings", status_code=201)
async def add_hearing(matter_id: str, body: HearingIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    day = _iso(body.date, "The hearing date")
    if not day:
        raise HTTPException(400, "Add the hearing date.")

    def edit(ws: dict) -> None:
        _room(ws["hearings"], "hearings")
        ws["hearings"].append({"id": str(uuid.uuid4()), "date": day, "court": body.court.strip(), "purpose": body.purpose.strip()})
    return await _change(matter_id, user, rev, "hearing.add", edit)


@router.delete("/matters/{matter_id}/hearings/{hearing_id}")
async def delete_hearing(matter_id: str, hearing_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        _item(ws["hearings"], hearing_id, "Hearing")
        ws["hearings"] = [h for h in ws["hearings"] if h["id"] != hearing_id]
    return await _change(matter_id, user, rev, "hearing.delete", edit)


@router.get("/diary")
async def diary(user: dict = Depends(_advocate)):
    """Tasks and hearings across every matter this advocate can open."""
    uid = user["id"]
    spaces = await db.st_workspaces.find({"$or": [{"owner_id": uid}, {"reviewers.user_id": uid}]}, {"_id": 0}).to_list(500)
    titles = {m["id"]: m["title"] async for m in db.nt_matters.find({"id": {"$in": [s["matter_id"] for s in spaces]}})}
    rows = []
    for ws in spaces:
        base = {"matter_id": ws["matter_id"], "matter": titles.get(ws["matter_id"], "Matter")}
        rows += [{**base, "type": "task", "id": o["id"], "date": o["task"]["date"], "title": o["task"]["title"],
                  "detail": o["task"]["owner"], "state": w.task_state(ws, o)} for o in ws["orders"] if o["task"]]
        rows += [{**base, "type": "hearing", "id": h["id"], "date": h["date"], "title": h["court"],
                  "detail": h["purpose"], "state": None} for h in ws["hearings"]]
    return {"court_feed": "not_connected", "items": sorted(rows, key=lambda r: r["date"])}


# ── Contract review ──────────────────────────────────────────────────────────

class ContractIn(BaseModel):
    party: Literal["supplier", "buyer"]
    schedules_read: bool = False


class DecisionIn(BaseModel):
    action: Literal["accept", "reject", "revise", "reopen"]
    reason: str = Field("", max_length=1000)
    text: str = Field("", max_length=4000)


def _contract(ws: dict, doc_id: str) -> dict:
    if doc_id not in ws["contracts"]:
        raise HTTPException(404, "Run the contract review first.")
    return ws["contracts"][doc_id]


@router.post("/matters/{matter_id}/contracts/{doc_id}/run")
async def run_contract(matter_id: str, doc_id: str, body: ContractIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    _, ws = await _load(matter_id, user, write=True)
    doc = _item(ws["documents"], doc_id, "Document")
    if doc["status"] == "unreadable" or not doc["included"]:
        raise HTTPException(409, "This document has no text to review, or it is left out of the matter.")
    whole = doc["status"] == "read" and body.schedules_read
    findings = await run_in_threadpool(playbook.run, await _passages(doc), body.party, whole)

    def edit(ws: dict) -> None:
        contract = {"doc_id": doc_id, "party": body.party, "schedules_read": body.schedules_read,
                    "playbook_version": playbook.VERSION, "playbook_approved_by": playbook.APPROVED_BY,
                    "run_at": w.now(), "findings": findings, "review": None}
        contract["run_sha"] = w.contract_sha(ws, contract)
        ws["contracts"][doc_id] = contract
    return await _change(matter_id, user, rev, "contract.run", edit)


@router.post("/matters/{matter_id}/contracts/{doc_id}/findings/{finding_id}")
async def decide_finding(matter_id: str, doc_id: str, finding_id: str, body: DecisionIn,
                         user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        contract = _contract(ws, doc_id)
        finding = _item(contract["findings"], finding_id, "Finding")
        if w.contract_state(ws, contract)["stale"]:
            raise HTTPException(409, "The contract or the matter changed. Run the review again.")
        if finding["result"] == "cannot_say" and body.action != "reopen":
            raise HTTPException(409, "Confirm that every page and schedule was read before deciding on a missing clause.")
        if body.action in ("reject", "revise") and len(body.reason.strip()) < 3:
            raise HTTPException(400, "Give a reason.")
        if body.action == "revise" and not body.text.strip():
            raise HTTPException(400, "Write the wording you want.")
        entry = {"action": body.action, "reason": body.reason.strip(), "by_name": _name(user), "at": w.now(),
                 "text": body.text.strip() if body.action == "revise" else finding["proposal"] if body.action == "accept" else None}
        finding["history"].append(entry)
        finding["decision"] = None if body.action == "reopen" else entry
    return await _change(matter_id, user, rev, f"contract.{body.action}", edit)


@router.post("/matters/{matter_id}/contracts/{doc_id}/review")
async def review_contract(matter_id: str, doc_id: str, user: dict = Depends(_verified), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        contract = _contract(ws, doc_id)
        state = w.contract_state(ws, contract)
        if state["stale"]:
            raise HTTPException(409, "The contract or the matter changed. Run the review again.")
        if state["open"]:
            raise HTTPException(409, f"{state['open']} points still need a decision.")
        contract["review"] = {"by_name": _name(user), "at": w.now(), "sha": state["review_sha"]}
    return await _change(matter_id, user, rev, "contract.review", edit)


# ── Judgment reader ──────────────────────────────────────────────────────────

class AnnotationIn(BaseModel):
    doc_id: str
    passage: int = Field(..., ge=1)
    label: Optional[Literal["facts", "submission", "issue", "reasoning", "holding", "remark", "outcome"]] = None
    note: str = Field("", max_length=4000)
    bookmark: bool = False


@router.put("/matters/{matter_id}/annotations")
async def annotate(matter_id: str, body: AnnotationIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """Label or note one paragraph. An empty one removes the note."""
    _, ws = await _load(matter_id, user, write=True)
    doc = _item(ws["documents"], body.doc_id, "Document")
    p = await _passage(doc, body.passage)

    def edit(ws: dict) -> None:
        def same(a: dict) -> bool:
            return (a["doc_id"], a["doc_version"], a["passage"]) == (doc["id"], doc["version"], p["n"])
        ws["annotations"] = [a for a in ws["annotations"] if not same(a)]
        if body.label or body.note.strip() or body.bookmark:
            _room(ws["annotations"], "annotations")
            ws["annotations"].append({
                "id": str(uuid.uuid4()), "doc_id": doc["id"], "doc_version": doc["version"], "passage": p["n"], "page": p["page"],
                "quote": p["text"], "label": body.label, "note": body.note.strip(), "bookmark": body.bookmark, "at": w.now()})
    return await _change(matter_id, user, rev, "annotation.save", edit)


@router.delete("/matters/{matter_id}/annotations/{annotation_id}")
async def delete_annotation(matter_id: str, annotation_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        _item(ws["annotations"], annotation_id, "Note")
        ws["annotations"] = [a for a in ws["annotations"] if a["id"] != annotation_id]
    return await _change(matter_id, user, rev, "annotation.delete", edit)


# ── Evidence handover ────────────────────────────────────────────────────────

class HandoverIn(BaseModel):
    doc_ids: List[str] = Field(..., min_length=1, max_length=100)
    include_memo: bool = False
    recipient: str = Field(..., min_length=2, max_length=200)
    purpose: str = Field(..., min_length=3, max_length=500)
    ends_on: str


class ConsentIn(BaseModel):
    by_name: str = Field(..., min_length=2, max_length=200)
    how: Literal["in_writing", "in_person", "by_phone"]


@router.put("/matters/{matter_id}/handovers/{handover_id}")
@router.post("/matters/{matter_id}/handovers", status_code=201)
async def save_handover(matter_id: str, body: HandoverIn, handover_id: Optional[str] = None,
                        user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    ends = _iso(body.ends_on, "The end date")
    if not ends or ends < date.today().isoformat():
        raise HTTPException(400, "The end date must be today or later.")

    def edit(ws: dict) -> None:
        ids = list(dict.fromkeys(body.doc_ids))
        for doc_id in ids:
            doc = _item(ws["documents"], doc_id, "Document")
            if doc["status"] == "unreadable" or not doc["included"]:
                raise HTTPException(400, f"“{doc['title']}” has no readable text, or is left out of the matter.")
        if body.include_memo and not ws["draft"]:
            raise HTTPException(400, "Build the memorandum before adding it.")
        fields = {"doc_ids": ids, "include_memo": body.include_memo, "recipient": body.recipient.strip(),
                  "purpose": body.purpose.strip(), "ends_on": ends}
        if handover_id:
            handover = _item(ws["handovers"], handover_id, "Handover")
            if handover["revoked_at"]:
                raise HTTPException(409, "This handover was stopped. Make a new one.")
            handover.update(fields)
        else:
            _room(ws["handovers"], "handovers")
            ws["handovers"].append({"id": str(uuid.uuid4()), **fields, "consent": None, "revoked_at": None,
                                    "created_at": w.now()})
    return await _change(matter_id, user, rev, "handover.save", edit)


@router.post("/matters/{matter_id}/handovers/{handover_id}/consent")
async def handover_consent(matter_id: str, handover_id: str, body: ConsentIn, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    """The advocate records that the owner agreed to exactly this list."""
    def edit(ws: dict) -> None:
        handover = _item(ws["handovers"], handover_id, "Handover")
        if handover["revoked_at"]:
            raise HTTPException(409, "This handover was stopped. Make a new one.")
        handover["consent"] = {"by_name": body.by_name.strip(), "how": body.how, "recorded_by": user["id"], "at": w.now(),
                               "manifest_sha": w.fingerprint(w.manifest(ws, handover))}
    return await _change(matter_id, user, rev, "handover.consent", edit)


@router.post("/matters/{matter_id}/handovers/{handover_id}/revoke")
async def revoke_handover(matter_id: str, handover_id: str, user: dict = Depends(_advocate), rev: int = Depends(_rev)):
    def edit(ws: dict) -> None:
        handover = _item(ws["handovers"], handover_id, "Handover")
        handover["revoked_at"] = handover["revoked_at"] or w.now()
    return await _change(matter_id, user, rev, "handover.revoke", edit)


@router.get("/matters/{matter_id}/handovers/{handover_id}/download")
async def download_handover(matter_id: str, handover_id: str, user: dict = Depends(_verified)):
    matter, ws = await _load(matter_id, user, write=True)
    handover = _item(ws["handovers"], handover_id, "Handover")
    state = w.handover_state(ws, handover)
    if state != "ready":
        raise HTTPException(409, {
            "revoked": "This handover was stopped.", "ended": "The end date has passed.",
            "needs_consent": "Record the owner's consent first.",
            "consent_cleared": "The records, recipient or dates changed after consent. Ask the owner again.",
            "needs_review": "The memorandum needs a current review before it leaves this matter.",
        }[state])
    texts = {i: await _passages(w.find(ws["documents"], i)) for i in handover["doc_ids"]}
    data = await run_in_threadpool(export.handover_pack, ws, matter["title"], handover, texts,
                                   await _originals([w.find(ws["documents"], i) for i in handover["doc_ids"]]))
    if not await db.st_workspaces.find_one({"matter_id": matter_id, "rev": ws["rev"]}, {"_id": 1}):
        raise HTTPException(409, "This matter was changed while the pack was being made. Try again.")
    await _audit(matter_id, user, "handover.download", ws["rev"])
    return _file(data, f"DHARA_handover_{handover_id[:8]}.zip")
