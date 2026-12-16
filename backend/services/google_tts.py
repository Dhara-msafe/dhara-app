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
}

MAX_CHARS = 4000  # well under Google's 5,000-byte request limit for most text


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


async def synthesize(text: str, language: str | None) -> bytes:
    """Return MP3 bytes for `text` spoken in `language`."""
    if not configured():
        raise google_stt.SttNotConfigured("Google voice is not set up")
    locale, name = voice_name(language)
    token = await asyncio.to_thread(google_stt._access_token_sync)
    project = (os.getenv("GOOGLE_CLOUD_PROJECT") or "").strip()
    body = {
        "input": {"text": text[:MAX_CHARS]},
        "voice": {"languageCode": locale, "name": name},
        "audioConfig": {"audioEncoding": "MP3"},
    }
    headers = {"Authorization": f"Bearer {token}", "x-goog-user-project": project}
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.post(ENDPOINT, json=body, headers=headers)
    if resp.status_code == 400 and "voice" in resp.text.lower():
        # Google doesn't (yet) have this voice for this language.
        raise VoiceUnavailable(locale)
    if resp.status_code != 200:
        raise RuntimeError(f"Google TTS {resp.status_code}: {resp.text[:300]}")
    audio = resp.json().get("audioContent") or ""
    if not audio:
        raise RuntimeError("Google TTS returned no audio")
    return base64.b64decode(audio)
