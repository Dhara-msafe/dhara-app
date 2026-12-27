"""Voter help: the dates of the current voter list revision, one state at a time.

The dates are in data/voter_list_dates.json, each with its official source and
the day it was checked. They come from the server, not the app, so a moved date
needs no new app build.
"""
import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response

from states import STATE_BY_CODE

router = APIRouter()

DATES_FILE = Path(__file__).resolve().parent.parent / "data" / "voter_list_dates.json"
DATE_KEYS = ("draft", "claims_from", "claims_to", "left_out_to", "decide_by", "final")


def load_dates() -> dict[str, dict]:
    data = json.loads(DATES_FILE.read_text(encoding="utf-8"))
    return {
        code: {
            "state": code,
            "state_name": STATE_BY_CODE[code]["name"],
            "dates": {k: schedule[k] for k in DATE_KEYS if k in schedule},
            "source": schedule["source"],
            "source_url": schedule["source_url"],
            "checked_on": data["checked_on"],
        }
        for schedule in data["schedules"]
        for code in schedule["states"]
    }


_DATES = load_dates()


@router.get("/voter/list-dates/{state_code}")
async def voter_list_dates(state_code: str, response: Response):
    found = _DATES.get(state_code.strip().upper())
    if not found:
        raise HTTPException(404, "Unknown state")
    response.headers["Cache-Control"] = "public, max-age=3600"
    return found
