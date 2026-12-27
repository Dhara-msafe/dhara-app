"""Every feature that asks for the main model gets the one the server really
uses, and the police letter is only taken from the AI when it is complete."""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import fir_engine  # noqa: E402
from services import ai_gateway, llm_client  # noqa: E402

SLOTS = {
    "informant_name": "Test Person", "informant_phone": "9000000000",
    "description": "My phone was stolen from my bag.",
}
SUBJECT = "Complaint regarding My phone was stolen from my bag."
END = "FREE LEGAL AID: NALSA 15100 | Women Helpline 181 | Cybercrime 1930 | Police 112"
LETTER = f"AI LETTER\nSubject: {SUBJECT}\nI, Test Person, state this.\nContact: 9000000000\n"

HINDI = "--- HINDI TRANSLATION ---\n" + "\n".join(fir_engine._translated_heads(SLOTS, [], "hi"))


@pytest.fixture
def switched():
    before = ai_gateway.current_chat_model()
    ai_gateway._set_primary_model("offered-in-our-region")
    yield
    ai_gateway._set_primary_model(before)


def draft(monkeypatch, answer, language="en", language_name="English"):
    used = []

    async def send(self, msg):
        used.append(self.model)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(llm_client.LlmChat, "send_message", send)
    letter = asyncio.run(fir_engine.generate_draft(SLOTS, [], [], language, language_name, "key"))
    return letter, used


def test_main_model_follows_the_switch(switched):
    assert llm_client.main_model() == (ai_gateway.PRIMARY.provider, "offered-in-our-region")


def test_the_police_letter_uses_the_switched_model(switched, monkeypatch):
    letter, used = draft(monkeypatch, LETTER + END)
    assert used == ["offered-in-our-region"]
    assert letter.startswith("AI LETTER")


def test_a_full_letter_in_two_languages_is_kept(monkeypatch):
    letter, _ = draft(monkeypatch, f"{LETTER}{HINDI}\nमैं शिकायत दर्ज कराना चाहता/चाहती हूँ।\n{END}", "hi", "Hindi")
    assert letter.startswith("AI LETTER")


@pytest.mark.parametrize("body", [
    "मैं यह शिकायत लिख रहा हूँ।",       # guessed that the writer is a man
    "मैं शिकायत दर्ज कराना चाहती हूँ।",  # or a woman
])
def test_a_letter_that_guesses_man_or_woman_is_not_used(monkeypatch, body):
    letter, _ = draft(monkeypatch, f"{LETTER}{HINDI}\n{body}\n{END}", "hi", "Hindi")
    assert "AI LETTER" not in letter


def test_a_translation_with_english_headings_is_not_used(monkeypatch):
    letter, _ = draft(monkeypatch, f"{LETTER}--- HINDI TRANSLATION ---\nअनुवाद\n{END}", "hi", "Hindi")
    assert "AI LETTER" not in letter


def test_the_fixed_letters_never_guess():
    for lang in ("hi", "mr", "ta"):
        assert not fir_engine._GENDER_GUESSED.search(fir_engine._fallback_translation(SLOTS, [], [], lang, ["theft"]))


@pytest.mark.parametrize("answer, language, language_name", [
    ("", "en", "English"),
    (LETTER, "en", "English"),                                  # cut off before the end
    ((LETTER + END).replace("9000000000", ""), "en", "English"),
    ((LETTER + END).replace(SUBJECT, "Chain snatching"), "en", "English"),
    (LETTER + END, "hi", "Hindi"),                              # no Hindi part
    (RuntimeError("404 NOT_FOUND"), "en", "English"),
])
def test_an_incomplete_letter_is_replaced_by_the_fixed_one(monkeypatch, answer, language, language_name):
    letter, _ = draft(monkeypatch, answer, language, language_name)
    assert "AI LETTER" not in letter
    assert f"Subject: {SUBJECT}" in letter and "9000000000" in letter and "NALSA 15100" in letter


@pytest.mark.parametrize("given, shown", [
    ("19:00", "7:00 PM"), ("19:00:00", "7:00 PM"), ("00:05", "12:05 AM"), ("12:30", "12:30 PM"),
    ("शाम करीब 7 बजे", "शाम करीब 7 बजे"), ("around 7 pm", "around 7 pm"), (None, None),
])
def test_the_time_is_written_the_way_people_say_it(given, shown):
    assert fir_engine._plain_time(given) == shown


def test_the_same_word_twice_with_a_slash_is_not_used(monkeypatch):
    letter, _ = draft(monkeypatch, f"{LETTER}{HINDI}\nநான் எழுதுகிறேன்/எழுதுகிறேன்.\n{END}", "hi", "Hindi")
    assert "AI LETTER" not in letter


def test_the_english_half_names_sections_in_english(monkeypatch):
    asked = []

    async def send(self, msg):
        asked.append(msg.text)
        raise RuntimeError("no AI")

    monkeypatch.setattr(llm_client.LlmChat, "send_message", send)
    section = {"section_number": "303", "section_heading": "चोरी", "section_heading_en": "Theft"}
    letter = asyncio.run(fir_engine.generate_draft(SLOTS, [section], [], "hi", "Hindi", "key"))
    assert "BNS Section 303: Theft" in asked[0] and "चोरी" not in asked[0].split("Date of report")[0]
    english, hindi = letter.split("--- HINDI TRANSLATION ---")
    assert "303: Theft" in english and "303: चोरी" in hindi
