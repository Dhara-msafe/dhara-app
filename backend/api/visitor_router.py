"""
Visitor help: the interpreter's translation.
POST /api/visitor/translate  {text, source_lang, target_lang}
  -> {translated_text, speak}   speak=false: show it, do not read it aloud
  413 too long, 422 {code: "insult"}, 429 daily limit, 502 no safe translation
The AI model, the rules and the checks are in services/interpreter.py.
"""
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from dependencies import current_user, db
from services import interpreter
from services.llm_client import llm_configured, main_model

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/visitor", tags=["visitor"])

# One turn is up to 2 translations. A real conversation stays far below this;
# it stops the endpoint from being used as a free translator by a script.
_USER_DAILY_LIMIT = 200


class TranslateIn(BaseModel):
    text: str
    source_lang: str  # e.g. "en"
    target_lang: str  # e.g. "hi"


async def _count(user_id: str) -> None:
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    doc = await db.usage_daily.find_one_and_update(
        {"scope": "visitor_translate", "day": day, "user_id": user_id},
        {"$inc": {"count": 1}}, upsert=True, return_document=True)
    if int(doc.get("count", 0)) > _USER_DAILY_LIMIT:
        raise HTTPException(429, "Too many translations today. Please try again tomorrow.")


@router.post("/translate")
async def translate(body: TranslateIn, user: dict = Depends(current_user)):
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "text is required")
    if body.source_lang not in interpreter.LANGUAGES or body.target_lang not in interpreter.LANGUAGES:
        raise HTTPException(400, "language not supported")
    if len(text) > interpreter.MAX_CHARS:
        raise HTTPException(413, "Please say it in shorter parts.")
    if not llm_configured(main_model()[0]):
        raise HTTPException(503, "The interpreter is not available right now.")

    await _count(user["id"])
    try:
        translated, speak = await interpreter.translate(text, body.source_lang, body.target_lang)
    except interpreter.Insult:
        raise HTTPException(422, {"code": "insult", "message": "Please say it without insults."})
    except interpreter.Unreliable:
        raise HTTPException(502, "The translation did not work. Please try again.")
    return {"translated_text": translated, "speak": speak}
