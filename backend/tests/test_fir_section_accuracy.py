"""Suggested law sections in the police letter: a section is named only when
the person's own words support it, and each heading matches the Act."""
import asyncio
import os
import sys
from pathlib import Path

import pytest

for key, value in {
    "MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "dhara_qa_fir_sections",
    "DEPLOYMENT_ENV": "preview", "JWT_SECRET": "x" * 40, "OUTBOUND_MODE": "simulate",
}.items():
    os.environ.setdefault(key, value)
sys.path.insert(0, str(Path(__file__).parent.parent))

import corpus_db  # noqa: E402
import fir_engine as F  # noqa: E402

# Marginal headings from the Bharatiya Nyaya Sanhita, 2023 (India Code).
ACT = {
    "74": "Assault or use of criminal force to woman with intent to outrage her modesty",
    "75": "Sexual harassment", "77": "Voyeurism", "78": "Stalking",
    "115": "Voluntarily causing hurt", "117": "Voluntarily causing grievous hurt",
    "351": "Criminal intimidation",
}


def suggested(monkeypatch, types, **slots):
    async def lookup(_db, number, act_hint=None):
        return {"section_number": number, "section_heading": ACT.get(number, number)}

    monkeypatch.setattr(corpus_db, "lookup_section", lookup)
    confirmed, _ = asyncio.run(F.suggest_sections(None, types, slots))
    return {s["section_number"] for s in confirmed}


def test_a_slap_is_hurt_not_grievous_hurt(monkeypatch):
    assert suggested(monkeypatch, ["assault"], description="My neighbour slapped me twice.") == {"115"}


def test_a_fracture_adds_grievous_hurt(monkeypatch):
    got = suggested(monkeypatch, ["assault"], description="He hit me with a rod.", assault_mlc="Fracture in left arm")
    assert got == {"115", "117"}


def test_remarks_alone_name_only_sexual_harassment(monkeypatch):
    got = suggested(monkeypatch, ["sexual_harassment"], description="A man made vulgar remarks at me on the bus.")
    assert got == {"75"}


@pytest.mark.parametrize("story, extra", [
    ("He touched me on the bus.", "74"),
    ("He secretly recorded a video in the changing room.", "77"),
    ("He follows me home from work every day.", "78"),
    ("He threatened to post my photos.", "351"),
])
def test_other_sections_need_the_persons_own_words(monkeypatch, story, extra):
    assert suggested(monkeypatch, ["sexual_harassment"], description=story) == {"75", extra}


def test_workplace_harassment_follows_the_same_rule(monkeypatch):
    assert suggested(monkeypatch, ["posh"], description="My manager sends me vulgar jokes.") == {"75"}


def test_stalking_type_still_names_stalking(monkeypatch):
    assert suggested(monkeypatch, ["stalking"], description="Someone is behind me daily.") == {"78"}


def test_translated_headings_match_the_act():
    t = F._BNS_HEADING_TRANS
    assert t["304"]["hi"] == "झपटमारी"            # 304 is snatching, not house theft
    assert "गंभीर" in t["117"]["hi"] and "प्रयास" not in t["117"]["hi"]  # grievous hurt, not an attempt
    assert t["309"]["mr"] == "जबरी चोरी" and t["310"]["mr"] == "दरोडा"
