"""The complaint that is printed and handed in is a plain letter: no notes from the app, in any language."""
import asyncio
import io
import os
import sys

import pytest
from pypdf import PdfReader

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import fir_engine  # noqa: E402
import fir_pdf  # noqa: E402
from fir_texts import FALLBACK_LETTER  # noqa: E402
from services import llm_client  # noqa: E402

SLOTS = {"informant_name": "Test Person", "informant_phone": "9000000000", "description": "My phone was stolen."}
AI_NOTE = """---
\u26a0\ufe0f CITIZEN DRAFT \u2014 NOT A REGISTERED FIR
Present this document at the nearest police station for official registration under Section 173(1) BNSS.
""" + fir_engine._BNS_SECTION_DISCLAIMER + """
FREE LEGAL AID: NALSA 15100 | Women Helpline 181 | Cybercrime 1930 | Police 112"""
APP_NOTES = ("CITIZEN DRAFT", "Present at the police station", "Present this document", "suggestions only",
             "separately verified", "FREE LEGAL AID", "15100")


@pytest.mark.parametrize("lang, name", [("en", "English"), ("hi", "Hindi"), ("mr", "Marathi"), ("ta", "Tamil")])
def test_the_fixed_letter(monkeypatch, lang, name):
    async def down(self, msg):
        raise RuntimeError("no AI")

    monkeypatch.setattr(llm_client.LlmChat, "send_message", down)
    draft = asyncio.run(fir_engine.generate_draft(SLOTS, [], [], lang, name, "k"))
    assert "CITIZEN DRAFT" in draft
    paper = fir_pdf.letter_for_paper(draft)
    assert not [note for note in APP_NOTES if note in paper]
    assert paper.startswith("Date: ")
    if lang != "en":
        assert FALLBACK_LETTER[lang]["draft_note"] in draft
        assert FALLBACK_LETTER[lang]["draft_note"] not in paper
    for kept in ("Test Person", "9000000000", "My phone was stolen.", "Signature: ____________"):
        assert kept in paper


def test_the_ai_letter_and_the_pdf():
    draft = f"To,\nThe Station House Officer\n\nThe officer was present at the police station.\n\n{AI_NOTE}"
    paper = fir_pdf.letter_for_paper(draft)
    assert "The officer was present at the police station." in paper
    assert not [note for note in APP_NOTES if note in paper] and not paper.endswith("-")
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(fir_pdf.build_fir_pdf(draft, []))).pages)
    assert "Station House Officer" in text and "15100" not in text and "draft" not in text.lower() and "NOT A REGISTERED" not in text


def test_the_date_goes_to_the_top_and_the_incident_date_stays():
    draft = ("To\nThe Station House Officer\n\nSubject: Complaint of theft\n\nDate of incident: 27 December 2026\n\n"
             "I request you to register the FIR.\n\nDate of report: 28 December 2026\n\nYours faithfully,\n\n"
             "Signature: ____________\nTest Person")
    paper = fir_pdf.letter_for_paper(draft)
    assert paper.startswith("Date: 28 December 2026\n\nTo\n") and paper.count("28 December 2026") == 1
    assert "\nDate of incident: 27 December 2026\n" in paper
    no_date = draft.replace("\n\nDate of report: 28 December 2026", "")
    assert fir_pdf.letter_for_paper(no_date).startswith("To\n")
    # A plain "Date:" in the story part is the date it happened.
    listed = no_date.replace("Date of incident:", "Date:")
    assert fir_pdf.letter_for_paper(listed) == listed


@pytest.mark.parametrize("line", ["रिपोर्ट की तिथि: 27 दिसंबर 2026", "अहवालाची तारीख: 27 December 2026", "அறிக்கை தேதி: 27 டிசம்பர் 2026"])
def test_the_date_in_the_translated_letter(line):
    draft = f"To\nA\n\n--- X TRANSLATION ---\n\nघटना की तिथि: 26 दिसंबर 2026\n\n{line}\n\nहस्ताक्षर: ____________"
    assert f"--- X TRANSLATION ---\n\n{line}\n\nघटना की तिथि: 26 दिसंबर 2026" in fir_pdf.letter_for_paper(draft)


def test_nothing_the_person_said_is_lost():
    draft = f"To\nThe Station House Officer\n\nA free legal aid office sent me.\n\nSignature: ____________\nTest Person\n\n{AI_NOTE}"
    assert fir_pdf.letter_for_paper(draft) == draft.split("\n\n---")[0]


@pytest.mark.parametrize("subject", ["Subject: Complaint of theft", "विषय: शिकायत: चोरी", "பொருள்: புகார்"])
def test_the_subject_has_an_empty_line_on_both_sides(subject):
    paper = fir_pdf.letter_for_paper(f"To\nPolice Station: ____________\n{subject}\nSir/Madam,\n\nMy phone was taken.")
    assert paper == f"To\nPolice Station: ____________\n\n{subject}\n\nSir/Madam,\n\nMy phone was taken."
