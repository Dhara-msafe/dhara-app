"""Cyber fraud: the state officer's contact for one state.

The contacts live in the database (`cyber_state_contacts`, `_id` = state code),
so a number can be corrected without a new app build. The app asks for one state
at a time, by `_id`, and keeps the answer on the phone.

data/cyber_state_contacts.json is the checked copy of the official page
(cybercrime.gov.in/contactus). At startup it fills the collection, and replaces a
record only when the file was checked more recently than the record.
"""
import json
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Response
from pymongo import UpdateOne
from pymongo.errors import BulkWriteError

from dependencies import db, logger
from states import STATE_BY_CODE

router = APIRouter()

SEED_FILE = Path(__file__).resolve().parent.parent / "data" / "cyber_state_contacts.json"
MEMORY_SECONDS = 600
_memory: dict[str, tuple[float, dict]] = {}


def seed_records() -> list[dict]:
    seed = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    return [
        {
            "_id": code,
            "phone": contact["phone"],
            "email": contact["email"],
            "grievance_email": contact["grievance_email"],
            "checked_on": seed["checked_on"],
            "source_url": seed["source_url"],
        }
        for code, contact in seed["contacts"].items()
    ]


async def seed_cyber_contacts() -> None:
    """Never blocks or fails startup."""
    try:
        await db.cyber_state_contacts.bulk_write(
            [
                UpdateOne(
                    {"_id": r["_id"], "checked_on": {"$lt": r["checked_on"]}},
                    {"$set": {k: v for k, v in r.items() if k != "_id"}},
                    upsert=True,
                )
                for r in seed_records()
            ],
            ordered=False,
        )
    except BulkWriteError as e:
        # A record that is already up to date does not match the filter, so the
        # upsert tries to insert it again: a duplicate key here means "keep it".
        if any(err.get("code") != 11000 for err in e.details.get("writeErrors", [])):
            logger.warning("[startup] cyber contacts: %s", type(e).__name__)
    except Exception as e:  # noqa: BLE001
        logger.warning("[startup] cyber contacts: %s", type(e).__name__)


@router.get("/cyber/contacts/{state_code}")
async def cyber_contact(state_code: str, response: Response):
    code = state_code.strip().upper()
    state = STATE_BY_CODE.get(code)
    if not state:
        raise HTTPException(404, "Unknown state")
    kept = _memory.get(code)
    if kept and time.monotonic() - kept[0] < MEMORY_SECONDS:
        contact = kept[1]
    else:
        contact = await db.cyber_state_contacts.find_one({"_id": code})
        if not contact:
            raise HTTPException(404, "No contact for this state")
        _memory[code] = (time.monotonic(), contact)
    response.headers["Cache-Control"] = "public, max-age=3600"
    return {
        "state": code,
        "state_name": state["name"],
        "phone": contact.get("phone"),
        "email": contact.get("email"),
        "grievance_email": contact.get("grievance_email"),
        "checked_on": contact.get("checked_on"),
        "source_url": contact.get("source_url"),
    }
