from services.chat_continuity import build_turns, earlier_questions, refers_back
from services.llm_client import LlmChat


def u(t, **k): return {"role": "user", "content": t, **k}
def a(t, **k): return {"role": "assistant", "content": t, **k}


def test_turns_alternate_and_skip_what_is_not_conversation():
    got = build_turns([
        a("stray"), u("first"), a("one", status="ok"),
        u("stopped"), u("sent twice"), u("sent twice"), a("two"),
        u("failed"), a("half", status="error", error="x"),
        u("refused"), a("no source", status="refused_no_corpus"),
        u("old", purged=True), u("empty"), a(""), u("blocked", status="blocked_paywall"),
        u("which law?"), a("Are you Hindu?", status="personal_law_disambiguation_asked"),
        u("no answer yet"),
    ])
    assert [t["content"] for t in got] == ["first", "one", "sent twice", "two", "which law?", "Are you Hindu?"]
    assert [t["role"] for t in got] == ["user", "assistant"] * 3
    assert earlier_questions(got) == ["which law?", "sent twice", "first"]


def test_long_chats_are_cut():
    got = build_turns([m for i in range(20) for m in (u(f"q{i}"), a("x" * 5000))])
    assert len(got) == 8 and got[0]["content"] == "q16"
    assert all(len(t["content"]) < 1300 for t in got)


def test_refers_back():
    assert refers_back("What documents do I need?", "AMBIGUOUS")
    assert refers_back("How long should I wait after that?", "TOPIC_CHANGE")
    assert not refers_back("What is the punishment for theft?", "TOPIC_CHANGE")
    # An older chat has no saved state, so every message in it is NEW_QUERY.
    assert refers_back("What documents do I need?", "NEW_QUERY", own_topic=False)
    assert not refers_back("What is the punishment for theft?", "NEW_QUERY", own_topic=True)
    assert not refers_back("What does IPC 166A say about it?", "EXPLICIT_STATUTE_REFERENCE")


def test_history_goes_in_front_of_the_new_question():
    turns = build_turns([u("q"), a("ans")])
    chat = LlmChat(system_message="s").with_history(turns)
    chat._history.append({"role": "user", "content": "new"})
    assert [c.role for c in chat._gemini_contents()] == ["user", "model", "user"]
    assert len(turns) == 2  # the caller's list is not changed
