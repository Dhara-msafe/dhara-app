"""
21 Dec 2026 (Callistus): someone accepted a trusted-circle invitation from the
WhatsApp / email page, THEN made a DHARA account. The link stayed without an
account, so only WhatsApp reached them. services/invite_linker now attaches
the account to such ACCEPTED links, by proven email only.
"""
from __future__ import annotations

import os
import re
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

from services import invite_linker as il  # noqa: E402


def _match(doc: dict, q: dict) -> bool:
    for k, v in q.items():
        have = doc.get(k)
        if isinstance(v, dict):
            if "$regex" in v:
                flags = re.I if "i" in v.get("$options", "") else 0
                if not isinstance(have, str) or not re.search(v["$regex"], have, flags):
                    return False
            if "$nin" in v and have in v["$nin"]:
                return False
        elif have != v:
            return False
    return True


class _Iter:
    def __init__(self, items):
        self._it = iter(items)

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


class _Coll:
    def __init__(self, docs):
        self.docs = docs

    def find(self, q):
        return _Iter([dict(d) for d in self.docs if _match(d, q)])

    async def find_one(self, q, proj=None):
        for d in self.docs:
            if _match(d, q):
                return dict(d)
        return None

    async def update_one(self, q, upd):
        for d in self.docs:
            if _match(d, q):
                d.update(upd.get("$set", {}))
                return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)

    async def distinct(self, field, q):
        return list(dict.fromkeys(d.get(field) for d in self.docs if _match(d, q)))


def _db(links, users):
    return SimpleNamespace(trusted_circle_links=_Coll(links), users=_Coll(users))


def _link(id_, status="accepted", email="friend@example.com", phone="+91 98765 43210"):
    return {"id": id_, "owner_id": "owner-1", "owner_name": "Callie",
            "contact_email": email, "contact_phone": phone,
            "status": status, "invitee_user_id": None}


FRIEND = {"id": "friend-1", "email": "friend@example.com", "email_verified": True}


@pytest.mark.asyncio
async def test_accepted_link_gets_account_on_sign_up_by_email():
    links = [_link("L1")]
    db = _db(links, [FRIEND])
    push = AsyncMock()
    with patch.object(il, "send_push", push):
        n = await il.link_pending_invites(db, "friend-1", "", "Friend@Example.com")
    assert n == 1
    assert links[0]["invitee_user_id"] == "friend-1"
    assert links[0]["status"] == "accepted"          # not asked again
    push.assert_awaited_once()
    assert "in the DHARA app too" in push.await_args.kwargs["data"]["message"]


@pytest.mark.asyncio
async def test_accepted_link_never_claimed_by_phone_alone():
    links = [_link("L1", email="")]
    db = _db(links, [{**FRIEND, "email": "other@example.com"}])
    with patch.object(il, "send_push", AsyncMock()):
        n = await il.link_pending_invites(db, "friend-1", "+919876543210", "other@example.com")
    assert n == 0
    assert links[0]["invitee_user_id"] is None


@pytest.mark.asyncio
@pytest.mark.parametrize("flag", [False, None])
async def test_unproven_email_does_not_collect_accepted_link(flag):
    user = {"id": "friend-1", "email": "friend@example.com"}
    if flag is not None:
        user["email_verified"] = flag
    links = [_link("L1")]
    db = _db(links, [user])
    with patch.object(il, "send_push", AsyncMock()):
        n = await il.link_accepted_invites(db, "friend-1", "friend@example.com")
    assert n == 0
    assert links[0]["invitee_user_id"] is None


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["declined", "revoked", "left"])
async def test_stopped_links_stay_out(status):
    links = [_link("L1", status=status)]
    db = _db(links, [FRIEND])
    with patch.object(il, "send_push", AsyncMock()):
        n = await il.link_accepted_invites(db, "friend-1", "friend@example.com")
    assert n == 0


@pytest.mark.asyncio
async def test_already_linked_and_own_links_untouched():
    linked = {**_link("L1"), "invitee_user_id": "someone-else"}
    own = {**_link("L2"), "owner_id": "friend-1"}
    db = _db([linked, own], [FRIEND])
    with patch.object(il, "send_push", AsyncMock()):
        n = await il.link_accepted_invites(db, "friend-1", "friend@example.com")
    assert n == 0
    assert linked["invitee_user_id"] == "someone-else"
    assert own["invitee_user_id"] is None


@pytest.mark.asyncio
async def test_startup_backfill_fixes_people_already_stuck():
    links = [_link("L1"), _link("L2", email="nobody@example.com")]
    pending_del = {"id": "gone-1", "email": "gone@example.com", "email_verified": True,
                   "deletion_due_at": "2027-01-20T00:00:00+00:00"}
    links.append(_link("L3", email="gone@example.com"))
    db = _db(links, [FRIEND, pending_del])
    with patch.object(il, "send_push", AsyncMock()):
        n = await il.backfill_accepted_links(db)
    assert n == 1
    assert links[0]["invitee_user_id"] == "friend-1"
    assert links[1]["invitee_user_id"] is None
    assert links[2]["invitee_user_id"] is None      # account waiting to be deleted
