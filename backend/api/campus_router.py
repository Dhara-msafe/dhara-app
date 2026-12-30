"""Campus safety: the ragging law and local numbers of one state.

data/campus_safety_states.json is the checked copy, the same file the app
carries (frontend/src/campus/states.json). When a law or a number changes,
change both files and `checked_on`: apps already installed take the newer one.
"""
import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response

router = APIRouter()

DATA = json.loads((Path(__file__).resolve().parent.parent / "data" / "campus_safety_states.json").read_text(encoding="utf-8"))


@router.get("/campus/states/{state_code}")
async def campus_state(state_code: str, response: Response):
    code = state_code.strip().upper()
    info = DATA["states"].get(code)
    if not info:
        raise HTTPException(404, "Unknown state")
    response.headers["Cache-Control"] = "public, max-age=3600"
    return {"state": code, "checked_on": DATA["checked_on"], "info": info}
