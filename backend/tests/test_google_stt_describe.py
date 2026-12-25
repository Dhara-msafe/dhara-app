"""A clip without words must be explained by what is really in it."""
import array
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from services.google_stt import examine_pcm, language_codes  # noqa: E402


def clip(level: int, seconds: float) -> bytes:
    return array.array("h", [level, -level] * int(8000 * seconds)).tobytes()


@pytest.mark.parametrize("pcm, reason", [
    (b"", "too_short"),
    (clip(8000, 0.4), "too_short"),
    (clip(0, 3), "no_sound"),                    # digital silence
    (clip(20, 3), "no_sound"),                   # about -64 dB
    (clip(8000, 0.1) + clip(0, 3), "no_sound"),  # a click, then the mic was cut off
    (clip(150, 3), "too_quiet"),                 # about -47 dB
    (clip(8000, 3), "no_words"),                 # about -12 dB
])
def test_reason(pcm, reason):
    got, log = examine_pcm(pcm)
    assert got == reason
    assert log.startswith(reason)


@pytest.mark.parametrize("lang, code", [
    ("fr", "fr-FR"), ("de", "de-DE"), ("es", "es-ES"), ("pt", "pt-BR"), ("it", "it-IT"), ("ja", "ja-JP"),
    ("ko", "ko-KR"), ("zh", "cmn-Hans-CN"), ("ar", "ar-XA"), ("ru", "ru-RU"), ("kok", "auto"), ("ur", "auto"),
])
def test_visitor_languages_are_named_to_google(lang, code):
    assert language_codes(lang) == [code]
