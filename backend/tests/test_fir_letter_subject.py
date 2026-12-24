"""The letter's Subject line: short, and only what the person told us."""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import fir_engine as fe  # noqa: E402

SLOTS = {
    "description": "Yesterday evening someone took my phone from my bag at Dadar station.",
    "incident_place_text": "Platform 2, Dadar railway station, Mumbai",
    "incident_date": "23 December 2026",
}
S303 = [{"section_number": "303", "section_heading": "Theft."}]
FULL = "Complaint of theft at Platform 2, Dadar railway station, Mumbai on 23 December 2026"


@pytest.mark.parametrize("change,expected", [
    ({}, FULL),
    ({"incident_date": None}, "Complaint of theft at Platform 2, Dadar railway station, Mumbai"),
    ({"incident_place_text": None}, "Complaint of theft on 23 December 2026"),
    ({"incident_place_text": "near the bus stop"}, "Complaint of theft, near the bus stop on 23 December 2026"),
    ({"incident_date": "last week"}, "Complaint of theft at Platform 2, Dadar railway station, Mumbai, last week"),
    ({"incident_date": None, "incident_place_text": None}, "Complaint of theft"),
])
def test_only_given_facts(change, expected):
    assert fe._letter_subject({**SLOTS, **change}, ["theft"]) == expected


def test_a_type_without_a_supporting_section_is_not_named():
    assert fe._shown_types(["theft", "robbery", "other"], S303) == ["theft"]


def test_unknown_type_uses_their_own_words():
    assert fe._letter_subject(SLOTS, []) == fe._subject_line(SLOTS["description"])


class _Down:
    def __init__(self, *a, **k): pass
    def with_model(self, *a, **k): return self
    def with_params(self, *a, **k): return self
    async def send_message(self, m):
        _Down.prompt = m.text
        raise RuntimeError("no AI")


@pytest.mark.parametrize("lang,line", [
    ("hi", "विषय: शिकायत: चोरी, Platform 2, Dadar railway station, Mumbai, 23 December 2026"),
    ("mr", "विषय: तक्रार: चोरी, Platform 2, Dadar railway station, Mumbai, 23 December 2026"),
    ("ta", "பொருள்: புகார்: திருட்டு, Platform 2, Dadar railway station, Mumbai, 23 December 2026"),
])
def test_same_line_in_prompt_backup_and_translation(monkeypatch, lang, line):
    monkeypatch.setattr(fe, "LlmChat", _Down)
    text = asyncio.run(fe.generate_draft(SLOTS, S303, [], lang, lang, "k", incident_types=["theft", "robbery"]))
    assert f"Subject: {FULL}\n" in text and line in text
    assert f'"Subject: {FULL}"' in _Down.prompt
