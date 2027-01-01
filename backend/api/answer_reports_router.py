"""
answer_reports_router.py
========================
"Report" under anything the AI wrote: Ask answers, complaint drafts, scan
results and reply letters, translations (29 Dec 2026).

Google Play's AI-generated content policy: people must be able to report a bad
AI answer without leaving the app, and the reports must be used. The app sends
one here; the team reads them on the admin dashboard, Ask DHARA tab.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from dependencies import current_user, db

router = APIRouter()

REASONS = {
    "wrong": "Wrong or out of date",
    "harmful": "Could harm someone",
    "offensive": "Offensive",
    "other": "Something else",
}
KINDS = {"answer": "Ask answer", "draft": "Draft", "scan": "Scan result", "translation": "Translation"}
MAX_PER_DAY = 50


class AnswerReportIn(BaseModel):
    kind: Literal["answer", "draft", "scan", "translation"] = "answer"
    reason: Literal["wrong", "harmful", "offensive", "other"]
    answer: str = Field(min_length=1)
    question: str = ""
    note: str = ""
    session_id: Optional[str] = None
    language: Optional[str] = None
    platform: Optional[str] = None


@router.post("/chat/report-answer")
async def report_answer(body: AnswerReportIn, user: dict = Depends(current_user)):
    now = datetime.now(timezone.utc)
    recent = await db.answer_reports.count_documents(
        {"user_id": user["id"], "created_at": {"$gte": (now - timedelta(days=1)).isoformat()}})
    if recent >= MAX_PER_DAY:
        raise HTTPException(429, "Too many reports today. Please try again tomorrow.")
    await db.answer_reports.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "kind": body.kind,
        "reason": body.reason,
        # Cut, never refused: a long answer must still be reportable.
        "answer": body.answer[:8000],
        "question": body.question[:2000],
        "note": body.note.strip()[:1000],
        "session_id": (body.session_id or "")[:80],
        "language": (body.language or "")[:10],
        "platform": (body.platform or "")[:20],
        "status": "new",
        "created_at": now.isoformat(),
    })
    return {"ok": True}
