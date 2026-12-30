"""The parts of "Download my data" that need choosing field by field
(30 Dec 2026, QA report on the Me tab).

Saved answers live in the `bookmarks` collection. The download and the My data
count used to read `saved_answers`, which nothing writes to, so saved answers
were always 0 and never in the file.

Trusted Circle people and journeys hold secrets next to the person's own data
(invite and status link tokens), so only the fields named here go in the file.
"""
from __future__ import annotations

_CIRCLE_FIELDS = (
    "contact_name", "contact_phone", "contact_email", "relationship", "kind",
    "contact_language", "permissions", "status", "muted", "created_at", "responded_at",
)
_JOURNEY_FIELDS = (
    "destination", "destination_lat", "destination_lng", "radius_meters", "status",
    "started_at", "expected_checkin_at", "safe_at", "sharing_revoked_at",
    "help_alert_at", "missed_checkin_notified_at", "last_location", "location_log",
)
_PLACE_FIELDS = ("label", "latitude", "longitude", "radius_meters", "created_at")


def _only(doc: dict, fields: tuple) -> dict:
    return {k: doc[k] for k in fields if doc.get(k) is not None}


async def count_saved_answers(db, uid: str) -> int:
    return await db.bookmarks.count_documents({"user_id": uid, "deleted": {"$ne": True}})


async def count_questions(db, uid: str) -> int:
    """Only what the person asked. DHARA's answers are in the same collection."""
    return await db.messages.count_documents(
        {"user_id": uid, "role": "user", "purged": {"$ne": True}})


async def saved_answers(db, uid: str) -> list[dict]:
    return await db.bookmarks.find(
        {"user_id": uid, "deleted": {"$ne": True}}, {"_id": 0, "user_id": 0}
    ).sort("created_at", 1).to_list(5000)


async def circle_and_journeys(db, uid: str) -> dict:
    links = await db.trusted_circle_links.find({"owner_id": uid}, {"_id": 0}).sort("created_at", 1).to_list(500)
    trips = await db.safety_journeys.find({"user_id": uid}, {"_id": 0}).sort("created_at", 1).to_list(2000)
    places = await db.safety_saved_places.find(
        {"owner_id": uid, "deleted_at": None}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return {
        "trusted_circle": [_only(x, _CIRCLE_FIELDS) for x in links],
        "head_out_trips": [_only(x, _JOURNEY_FIELDS) for x in trips if x.get("kind") != "family"],
        "family_journeys": [_only(x, _JOURNEY_FIELDS) for x in trips if x.get("kind") == "family"],
        "saved_places": [_only(x, _PLACE_FIELDS) for x in places],
    }
