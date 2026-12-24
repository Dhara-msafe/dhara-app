"""The backup police letter, the notice types and the notice limit."""
import re
from pathlib import Path

import fir_engine as F
import pytest
from config import settings

SLOTS = {
    "informant_name": "Asha Rao", "informant_phone": "9800000001", "informant_address": "Flat 2, Pune",
    "description": "My phone was taken from my hand near the bus stop.", "incident_date": "23 December 2026",
    "incident_time": "7:30 PM", "incident_place_text": "Swargate bus stop, Pune", "force_used": "no",
    "injury": "no", "theft_items": "Samsung phone",
}
SECTIONS = [{"section_number": "303", "section_heading": "Theft"}]


@pytest.mark.asyncio
@pytest.mark.parametrize("lang,name,heading", [
    ("hi", "Hindi", "चोरी"), ("mr", "Marathi", "चोरी"), ("ta", "Tamil", "திருட்டு"), ("en", "English", None),
])
async def test_backup_letter_is_complete_in_every_language(monkeypatch, lang, name, heading):
    def boom(*a, **k):
        raise RuntimeError("no AI")
    monkeypatch.setattr(F, "LlmChat", boom)
    letter = await F.generate_draft(SLOTS, SECTIONS, [], lang, name, "key")
    english, _, translated = letter.partition(f"--- {name.upper()} TRANSLATION ---")
    for v in ("Asha Rao", "9800000001", "Swargate bus stop, Pune", "Samsung phone", "173(2)", "Signature"):
        assert v in english
        if heading:
            assert v in translated or v == "Signature"
    assert bool(translated) == bool(heading)
    if heading:
        assert heading in translated
        assert ": no" not in translated and "None" not in translated


def test_every_notice_type_is_accepted():
    """The list on the phone (frontend/src/drafts.ts), the server and the scanner agree."""
    from api.chat_router import DRAFT_TYPES
    from api.scan_router import TEMPLATE_FIELDS
    source = (Path(__file__).parents[2] / "frontend/src/drafts.ts").read_text(encoding="utf-8")
    assert DRAFT_TYPES == set(re.findall(r"^    type: '(\w+)'", source, re.M))
    assert set(TEMPLATE_FIELDS) <= DRAFT_TYPES


def test_no_dead_end_while_the_limit_is_off():
    assert settings.DRAFTS_LIMIT_ENABLED is False
    assert settings.drafts_remaining(50) == 1
