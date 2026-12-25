"""Google Cloud Text-to-Speech (Chirp 3 HD voices) — reads answers aloud.

Used by /api/voice/tts in place of OpenAI tts-1, which OpenAI shuts down on
6 Jan 2027. Chirp 3 HD voices sound natural (not robotic) in English (India)
and 10 Indian languages.

Setup (Railway variables — the same ones dictation uses, see google_stt.py):
    GOOGLE_CLOUD_PROJECT          Google Cloud project id
    GOOGLE_SERVICE_ACCOUNT_JSON   service account JSON key; the project must
                                  have the "Cloud Text-to-Speech API" enabled
    GOOGLE_TTS_VOICE              optional voice name, default "Kore" (female);
                                  e.g. "Aoede", "Leda" (female), "Charon",
                                  "Puck" (male)

Languages with no Chirp 3 HD voice (Odia, Assamese, ...) raise
VoiceUnavailable; the web app then reads the answer with the phone's own voice.
Text is never stored or logged.
"""
from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
import unicodedata

import httpx

from services import google_stt

logger = logging.getLogger("google_tts")

ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize"

# Our app language codes → Chirp 3 HD locales (docs: cloud.google.com/
# text-to-speech/docs/chirp3-hd). Punjabi is a Google preview voice.
CHIRP3_HD_LOCALES: dict[str, str] = {
    "en": "en-IN", "hi": "hi-IN", "bn": "bn-IN", "ta": "ta-IN", "te": "te-IN",
    "mr": "mr-IN", "gu": "gu-IN", "kn": "kn-IN", "ml": "ml-IN", "ur": "ur-IN",
    "pa": "pa-IN",
    # Visitor help: the visitor's own language, for the interpreter.
    "fr": "fr-FR", "de": "de-DE", "es": "es-ES", "pt": "pt-BR", "it": "it-IT",
    "ja": "ja-JP", "ko": "ko-KR", "zh": "cmn-CN", "ar": "ar-XA", "ru": "ru-RU",
}

# Google's limits are in BYTES, not characters. Telugu, Hindi and the other
# Indian scripts take 3 bytes per character in UTF-8, so 4,000 characters of
# Telugu is ~12,000 bytes.
#  - one request may carry at most 5,000 bytes of text;
#  - Chirp 3 HD also refuses any single SENTENCE longer than roughly 900 bytes
#    (measured 19 Dec 2026 on api.askdhara.in: 839 bytes of Telugu works,
#    927 fails; ~830 characters of English works, ~1,100 fails). Line breaks
#    and commas do not count as sentence ends. Bullet lists in answers have no
#    full stops, so a 4-bullet Telugu list (~1,070 bytes) failed every time and
#    the app showed "Speaker unavailable".
REQUEST_MAX_BYTES = 4500
SENTENCE_MAX_BYTES = 600
MAX_TOTAL_BYTES = 30000  # safety cap per call (the app sends ~220-character pieces)

_SENTENCE_END = ".!?।॥。！？؟۔"
_BULLET = re.compile(r"^\s*(?:[-*•·▪►]+|\d{1,2}[.)])\s+")
_MARKDOWN = re.compile(r"(\*\*|__|`+|^#{1,6}\s*)", re.MULTILINE)


class VoiceUnavailable(Exception):
    """No Google voice for this language."""


def configured() -> bool:
    return google_stt.configured()


def _locale(language: str | None) -> str:
    code = (language or "en").strip().lower().replace("_", "-")
    if code in CHIRP3_HD_LOCALES:
        return CHIRP3_HD_LOCALES[code]
    base = code.split("-")[0]
    if base in CHIRP3_HD_LOCALES:
        return CHIRP3_HD_LOCALES[base]
    raise VoiceUnavailable(code)


def voice_name(language: str | None) -> tuple[str, str]:
    locale = _locale(language)
    voice = (os.getenv("GOOGLE_TTS_VOICE") or "Kore").strip()
    return locale, f"{locale}-Chirp3-HD-{voice}"


def _nbytes(text: str) -> int:
    return len(text.encode("utf-8"))


def _speakable(text: str) -> str:
    """Turn an on-screen answer into plain sentences Google can read.

    Removes markdown marks, bullet markers and emoji, and ends every line with
    a full stop, so each bullet becomes its own sentence."""
    text = _MARKDOWN.sub("", text or "")
    lines: list[str] = []
    for raw in text.splitlines():
        line = _BULLET.sub("", raw)
        # Emoji and pictographs (e.g. the warning sign) are read out oddly or not at all.
        line = "".join(ch for ch in line if unicodedata.category(ch) != "So"
                       and ch not in "\ufe0f\u200d")
        line = " ".join(line.split())
        if not line:
            continue
        if line[-1] == ":":
            line = line[:-1].rstrip()
        if line and line[-1] not in _SENTENCE_END:
            line += "."
        if line:
            lines.append(line)
    return " ".join(lines)


def _cut(text: str, max_bytes: int) -> list[str]:
    """Cut one over-long sentence at commas, then spaces, then characters."""
    for sep in (r"(?<=[,;:])\s+", r"\s+", None):
        parts = re.split(sep, text) if sep else list(text)
        if sep and len(parts) == 1:
            continue
        joiner = "" if sep is None else " "
        out: list[str] = []
        cur = ""
        for part in parts:
            trial = f"{cur}{joiner}{part}" if cur else part
            if _nbytes(trial) <= max_bytes:
                cur = trial
            else:
                if cur:
                    out.append(cur)
                cur = part
        if cur:
            out.append(cur)
        if all(_nbytes(p) <= max_bytes for p in out):
            return out
    return [text]  # unreachable in practice


def _sentences(text: str) -> list[str]:
    """Split into sentences, none longer than SENTENCE_MAX_BYTES."""
    pieces = re.split(rf"(?<=[{re.escape(_SENTENCE_END)}])\s+", text)
    out: list[str] = []
    for piece in pieces:
        piece = piece.strip()
        if not piece:
            continue
        if _nbytes(piece) <= SENTENCE_MAX_BYTES:
            out.append(piece)
            continue
        for part in _cut(piece.rstrip(_SENTENCE_END), SENTENCE_MAX_BYTES - 3):
            part = part.rstrip(",;: ")
            out.append(part + ("" if part[-1:] in _SENTENCE_END else "."))
    return out


def plan_requests(text: str) -> list[str]:
    """The texts to send to Google, each within the byte limits, in order."""
    requests: list[str] = []
    cur = ""
    total = 0
    for sentence in _sentences(_speakable(text)):
        size = _nbytes(sentence) + 1
        if total + size > MAX_TOTAL_BYTES:
            break
        total += size
        trial = f"{cur} {sentence}" if cur else sentence
        if _nbytes(trial) <= REQUEST_MAX_BYTES:
            cur = trial
        else:
            requests.append(cur)
            cur = sentence
    if cur:
        requests.append(cur)
    return requests


async def synthesize(text: str, language: str | None) -> bytes:
    """Return MP3 bytes for `text` spoken in `language`."""
    if not configured():
        raise google_stt.SttNotConfigured("Google voice is not set up")
    locale, name = voice_name(language)
    pieces = plan_requests(text)
    if not pieces:
        raise RuntimeError("Nothing to read aloud")
    token = await asyncio.to_thread(google_stt._access_token_sync)
    project = (os.getenv("GOOGLE_CLOUD_PROJECT") or "").strip()
    headers = {"Authorization": f"Bearer {token}", "x-goog-user-project": project}
    audio = b""
    async with httpx.AsyncClient(timeout=30) as client:
        for piece in pieces:
            body = {
                "input": {"text": piece},
                "voice": {"languageCode": locale, "name": name},
                "audioConfig": {"audioEncoding": "MP3"},
            }
            resp = await client.post(ENDPOINT, json=body, headers=headers)
            if resp.status_code == 400 and "voice" in resp.text.lower() \
                    and "sentence" not in resp.text.lower():
                # Google doesn't (yet) have this voice for this language.
                raise VoiceUnavailable(locale)
            if resp.status_code != 200:
                raise RuntimeError(
                    f"Google TTS {resp.status_code} ({locale}, {_nbytes(piece)} bytes): "
                    f"{resp.text[:300]}"
                )
            content = resp.json().get("audioContent") or ""
            if not content:
                raise RuntimeError("Google TTS returned no audio")
            # Google's MP3 has no ID3/Xing header, so clips join end to end.
            audio += base64.b64decode(content)
    return audio
