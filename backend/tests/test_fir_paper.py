"""The complaint that is printed and handed in carries no draft note, in any language."""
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
The BNS sections named above are suggestions only."""


@pytest.mark.parametrize("lang, name", [("en", "English"), ("hi", "Hindi"), ("mr", "Marathi"), ("ta", "Tamil")])
def test_the_fixed_letter(monkeypatch, lang, name):
    async def down(self, msg):
        raise RuntimeError("no AI")

    monkeypatch.setattr(llm_client.LlmChat, "send_message", down)
    draft = asyncio.run(fir_engine.generate_draft(SLOTS, [], [], lang, name, "k"))
    assert "CITIZEN DRAFT" in draft
    paper = fir_pdf.letter_for_paper(draft)
    assert "CITIZEN DRAFT" not in paper and "Present at the police station" not in paper
    if lang != "en":
        assert FALLBACK_LETTER[lang]["draft_note"] in draft
        assert FALLBACK_LETTER[lang]["draft_note"] not in paper
    for kept in ("Test Person", "9000000000", "My phone was stolen.", "Signature: ____________", "suggestions only"):
        assert kept in paper


def test_the_ai_letter_and_the_pdf():
    draft = f"To,\nThe Station House Officer\n\nThe officer was present at the police station.\n\n{AI_NOTE}"
    paper = fir_pdf.letter_for_paper(draft)
    assert "The officer was present at the police station." in paper and "suggestions only" in paper
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(fir_pdf.build_fir_pdf(draft, []))).pages)
    assert "Police Complaint" in text and "draft" not in text.lower() and "NOT A REGISTERED" not in text
