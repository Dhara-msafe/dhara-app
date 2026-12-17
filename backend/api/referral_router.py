"""GET /api/referrals/me — the signed-in person's Dhara ID, invite link and
how many people joined with it (a number only, never who)."""
import os

from fastapi import APIRouter, Depends, HTTPException

from dependencies import db, current_user
from services.referrals import joined_count

router = APIRouter()

# Where the invite link opens (the web app's sign-up page).
INVITE_BASE = os.environ.get("PUBLIC_APP_URL", "https://api.askdhara.in").rstrip("/")


@router.get("/referrals/me")
async def my_referrals(user: dict = Depends(current_user)):
    if user.get("is_guest"):
        raise HTTPException(403, "Create a free account to invite people.")
    did = user.get("dhara_id")
    return {
        "dhara_id": did,
        "invite_link": f"{INVITE_BASE}/signup?ref={did}" if did else None,
        "joined": await joined_count(db, user["id"]),
    }
