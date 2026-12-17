"""App step notes for the admin Activity trace (17 Dec 2026).

Some flows run only on the phone (code phrase -> Evidence Locker recording),
so the dashboard could not show where they broke. Test builds call
POST /api/trace/event/<name> at each step; the request itself (with the usual
X-Dhara-Screen/Session headers) is what shows up in Activity trace when
DEBUG_LOG_ENABLED is on. Nothing is stored here, no body is read, and only
the fixed step names below are accepted: never audio, text or the phrase.
"""
from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/trace")

ALLOWED_EVENTS = frozenset({
    "code_phrase_matched",
    "code_phrase_listening_stopped",
    "evidence_trigger_recording_started",
    "evidence_trigger_recording_failed",
    "evidence_trigger_recording_saved",
    "evidence_trigger_recording_save_failed",
    "evidence_trigger_stopped_by_mic",
    "evidence_trigger_stopped_in_locker",
    "mic_released",
})


@router.post("/event/{name}")
async def trace_event(name: str):
    if name not in ALLOWED_EVENTS:
        raise HTTPException(404, "Unknown event")
    return {"ok": True}
