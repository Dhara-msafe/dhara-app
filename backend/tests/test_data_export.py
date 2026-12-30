"""30 Dec 2026 (QA report on the Me tab): "Download my data" left out saved
answers, Trusted Circle people and journeys, and My data counted DHARA's
answers as questions. No database needed."""
import asyncio

from services import data_export as de


class _Cur:
    def __init__(self, docs): self.docs = docs
    def sort(self, *_a): return self
    async def to_list(self, _n): return [dict(d) for d in self.docs]


def _hit(d, f):
    for k, v in f.items():
        if isinstance(v, dict) and "$ne" in v:
            if d.get(k) == v["$ne"]:
                return False
        elif d.get(k) != v:
            return False
    return True


class _Coll:
    def __init__(self, docs): self.docs = docs
    def find(self, f, proj=None):
        hide = [k for k, v in (proj or {}).items() if v == 0]
        return _Cur([{k: v for k, v in d.items() if k not in hide} for d in self.docs if _hit(d, f)])
    async def count_documents(self, f): return sum(_hit(d, f) for d in self.docs)


class _DB:
    bookmarks = _Coll([
        {"user_id": "u1", "client_id": "a", "question": "Q", "answer": "A", "deleted": False},
        {"user_id": "u1", "client_id": "b", "answer": "removed", "deleted": True},
        {"user_id": "u2", "client_id": "c", "answer": "someone else", "deleted": False}])
    messages = _Coll([
        {"user_id": "u1", "role": "user"}, {"user_id": "u1", "role": "assistant"},
        {"user_id": "u1", "role": "user", "purged": True}, {"user_id": "u2", "role": "user"}])
    trusted_circle_links = _Coll([
        {"owner_id": "u1", "contact_name": "Amma", "contact_phone": "+91", "status": "accepted",
         "invite_token_hash": "SECRET", "invitee_user_id": "u9"},
        {"owner_id": "u2", "contact_name": "Not mine"}])
    safety_journeys = _Coll([
        {"user_id": "u1", "token": "SECRET", "destination": "College", "status": "safe", "kind": None},
        {"user_id": "u1", "token": "SECRET", "destination": "Nani", "status": "safe", "kind": "family"},
        {"user_id": "u2", "destination": "Not mine"}])
    safety_saved_places = _Coll([
        {"owner_id": "u1", "label": "Home", "latitude": 1.0, "deleted_at": None},
        {"owner_id": "u1", "label": "Old", "deleted_at": "2026-12-01"}])


def test_saved_answers_come_from_where_they_are_saved():
    assert asyncio.run(de.count_saved_answers(_DB, "u1")) == 1
    rows = asyncio.run(de.saved_answers(_DB, "u1"))
    assert [r["client_id"] for r in rows] == ["a"] and "user_id" not in rows[0]


def test_only_the_persons_own_questions_are_counted():
    assert asyncio.run(de.count_questions(_DB, "u1")) == 1


def test_circle_and_journeys_are_in_the_file_without_link_secrets():
    out = asyncio.run(de.circle_and_journeys(_DB, "u1"))
    assert [c["contact_name"] for c in out["trusted_circle"]] == ["Amma"]
    assert [t["destination"] for t in out["head_out_trips"]] == ["College"]
    assert [t["destination"] for t in out["family_journeys"]] == ["Nani"]
    assert [p["label"] for p in out["saved_places"]] == ["Home"]
    assert "SECRET" not in str(out) and "Not mine" not in str(out) and "u9" not in str(out)
