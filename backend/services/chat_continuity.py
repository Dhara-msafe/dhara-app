"""What was said earlier in a chat, for the next answer.

Every question used to reach the model alone, so "how long do I wait after
that?" had nothing to refer to, in a running chat and in one continued from
the history alike. Here the last turns of the same chat are read back from the
database and put in front of the new question.
"""
from __future__ import annotations

import re

MAX_MESSAGES = 8          # four questions with their answers
MAX_QUESTION_CHARS = 1000
MAX_ANSWER_CHARS = 1200

# Not part of the conversation: failed or refused answers and paywall blocks.
_SKIP = {
    "error", "blocked_paywall",
    "refused_no_corpus", "refused_non_indian", "refused_not_legal",
}

EARLIER_TURNS_NOTE = (
    "\n\nEARLIER MESSAGES: this chat has earlier messages, given before the user's new "
    "message. Use them only to understand what the new message refers to and the facts the "
    "user already gave; do not ask for those facts again. They are not a legal source: rely "
    "only on the verified sources given for this reply, and if an earlier answer disagrees "
    "with them, follow the sources. If the new message is about something else, ignore the "
    "earlier ones."
)


def _cut(text: str, limit: int) -> str:
    text = (text or "").strip()
    return text if len(text) <= limit else text[:limit].rstrip() + " …"


def build_turns(messages: list[dict]) -> list[dict]:
    """Oldest-first messages → clean question/answer pairs for the model.

    A question that never got a usable answer (stopped, failed, refused, sent
    twice by a retry) is left out with it, so the turns always alternate.
    """
    turns: list[dict] = []
    question = None
    for m in messages:
        role, content = m.get("role"), (m.get("content") or "").strip()
        if m.get("purged") or not content:
            continue
        if role == "user":
            question = None if m.get("status") in _SKIP else content
        elif role == "assistant" and question:
            if m.get("status") not in _SKIP and not m.get("error"):
                turns.append({"role": "user", "content": _cut(question, MAX_QUESTION_CHARS)})
                turns.append({"role": "assistant", "content": _cut(content, MAX_ANSWER_CHARS)})
            question = None
    return turns[-MAX_MESSAGES:]


async def earlier_turns(db, session_id: str, user_id: str) -> list[dict]:
    """The last turns of this person's own chat. Call BEFORE saving the new question."""
    rows = await db.messages.find(
        {"session_id": session_id, "user_id": user_id, "purged": {"$ne": True}},
        {"_id": 0, "role": 1, "content": 1, "status": 1, "error": 1},
    ).sort("created_at", -1).to_list(MAX_MESSAGES * 3)
    return build_turns(rows[::-1])


_REFERS_BACK = re.compile(
    r"\b(it|its|that|this|these|those|they|them|he|she|him|her|then|next|instead|"
    r"above|earlier|before that|after that|same|also|what if|and if|what about)\b", re.I)


def refers_back(message: str, turn_type: str | None, own_topic: bool = False) -> bool:
    """Does this message lean on the earlier ones? Only asked when its own
    words found no law, so a short question without a subject counts too.
    own_topic: the query parser found an issue or action in it."""
    if turn_type == "EXPLICIT_STATUTE_REFERENCE":
        return False
    if _REFERS_BACK.search(message or ""):
        return True
    if turn_type == "TOPIC_CHANGE" or (turn_type == "NEW_QUERY" and own_topic):
        return False
    return len((message or "").split()) <= 12


def earlier_questions(turns: list[dict]) -> list[str]:
    """The person's own earlier questions, newest first."""
    return [t["content"] for t in reversed(turns) if t["role"] == "user"]
