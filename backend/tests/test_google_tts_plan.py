"""Offline tests for services.google_tts.plan_requests (no network, no keys).

Google Chirp 3 HD refuses any sentence over ~900 bytes and any request over
5,000 bytes. Telugu/Hindi use 3 bytes per character, and bullet lists have no
full stops, so a 4-bullet Telugu answer used to fail ("Speaker unavailable").
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from services.google_tts import (  # noqa: E402
    REQUEST_MAX_BYTES,
    SENTENCE_MAX_BYTES,
    _sentences,
    plan_requests,
    voice_name,
)

TELUGU_LIST = (
    "మీరు చేయగలిగినవి:\n"
    "- దగ్గరలోని పోలీస్ స్టేషన్\u200cకు వెళ్లి దొంగతనంపై వెంటనే FIR నమోదు చేయండి\n"
    "- మీ వాహనం సమాచారాన్ని రవాణా శాఖకు పంపాలని పోలీసులను కోరండి\n"
    "- మీ వాహనం దొంగిలించబడినందున దాని రిజిస్ట్రేషన్ నిలిపివేయాలని రవాణా అధికారికి దరఖాస్తు చేయండి\n"
    "- అనుమతి లేకుండా వాహనం నడిపినందుకు మూడు నెలల జైలు లేదా ఐదు వేల రూపాయల జరిమానా విధించేలా పోలీసులకు ఫిర్యాదు చేయండి\n\n"
    "⚠️ చట్టపరమైన సమాచారం, చట్టపరమైన సలహా కాదు."
)


def _b(s):
    return len(s.encode("utf-8"))


def test_bullets_become_sentences():
    (req,) = plan_requests(TELUGU_LIST)
    sentences = _sentences(req)
    assert len(sentences) == 6
    assert all(_b(s) <= SENTENCE_MAX_BYTES for s in sentences)
    assert "-" not in req and "⚠" not in req and "\n" not in req


def test_long_sentence_without_full_stop_is_cut():
    text = "మీ స్కూటీ దొంగిలించబడితే వెంటనే " * 60
    for req in plan_requests(text):
        assert _b(req) <= REQUEST_MAX_BYTES
        assert all(_b(s) <= SENTENCE_MAX_BYTES for s in _sentences(req))


def test_long_text_split_into_several_requests():
    text = "మీ స్కూటీ దొంగిలించబడితే వెంటనే ఫిర్యాదు చేయండి. " * 120
    reqs = plan_requests(text)
    assert len(reqs) > 1
    assert all(_b(r) <= REQUEST_MAX_BYTES for r in reqs)


def test_english_unchanged_apart_from_markdown():
    assert plan_requests("**Steps:**\n1. Go to police\n2. File FIR") == [
        "Steps. Go to police. File FIR."
    ]
    assert plan_requests("Section 3.5 applies. Fine is Rs. 5,000!") == [
        "Section 3.5 applies. Fine is Rs. 5,000!"
    ]


def test_empty_text():
    assert plan_requests("  \n ⚠️ \n") == []


@pytest.mark.parametrize("lang, voice", [
    ("en", "en-IN"), ("hi", "hi-IN"), ("fr", "fr-FR"), ("de", "de-DE"), ("es", "es-ES"), ("pt", "pt-BR"),
    ("it", "it-IT"), ("ja", "ja-JP"), ("ko", "ko-KR"), ("zh", "cmn-CN"), ("ar", "ar-XA"), ("ru", "ru-RU"),
])
def test_every_visitor_language_has_a_voice(lang, voice):
    assert voice_name(lang)[0] == voice


def test_chinese_arabic_urdu_endings_get_no_extra_full_stop():
    for line in ("我的护照丢了。", "هل تساعدني؟", "میری مدد کریں۔"):
        assert plan_requests(line) == [line]
