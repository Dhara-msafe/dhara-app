"""Google Cloud Speech-to-Text (V2, Chirp 3) — turns a recorded clip into text.

Used by /api/voice/transcribe (Ask, FIR draft, Lookup and intake mics) and the
advocate Notetaker in place of OpenAI Whisper, which OpenAI shuts down on
26 Feb 2027. Live words while speaking come from the phone/browser itself
(frontend src/voice/liveDictation.ts); this is the server-side backup for
anything recorded.

Setup (Railway variables — entered by the team, never in code):
    GOOGLE_CLOUD_PROJECT          Google Cloud project id (same project as Maps)
    GOOGLE_SERVICE_ACCOUNT_JSON   JSON key of a service account with the
                                  "Cloud Speech Client" role
    GOOGLE_STT_LOCATION           optional, default "us" (Chirp 3 needs a
                                  regional endpoint; "global" is not allowed)
    GOOGLE_STT_MODEL              optional, default "chirp_3"

How it works: the clip (m4a from the phone app, webm/ogg from browsers, any
other common format) is decoded on the server to 16 kHz mono PCM with PyAV,
cut into pieces under one minute (Google's limit for a quick request), and
each piece is sent to Google. The pieces' text is joined in order.
Audio is never stored or logged.
"""
from __future__ import annotations

import array
import asyncio
import base64
import io
import json
import logging
import math
import os
import sys
import time
from typing import Optional

import httpx

logger = logging.getLogger("google_stt")

SAMPLE_RATE = 16000
CHUNK_SECONDS = 55               # Google's quick (sync) request takes < 60 s
_BYTES_PER_SECOND = SAMPLE_RATE * 2  # 16-bit mono

# Our app language codes → Chirp 3 language codes. Anything not listed is
# sent as "auto" (Chirp 3 detects the spoken language itself).
CHIRP3_LANGUAGES: dict[str, str] = {
    "en": "en-IN", "hi": "hi-IN", "bn": "bn-IN", "ta": "ta-IN", "te": "te-IN",
    "mr": "mr-IN", "gu": "gu-IN", "kn": "kn-IN", "ml": "ml-IN",
    "pa": "pa-Guru-IN", "or": "or-IN", "as": "as-IN",
    # Urdu is not on Google's Chirp 3 list, so it goes as "auto".
    # Visitor help: the visitor's own language, for the interpreter.
    "fr": "fr-FR", "de": "de-DE", "es": "es-ES", "pt": "pt-BR", "it": "it-IT",
    "ja": "ja-JP", "ko": "ko-KR", "zh": "cmn-Hans-CN", "ar": "ar-XA", "ru": "ru-RU",
}


class SttNotConfigured(RuntimeError):
    pass


class NoSpeech(Exception):
    """No words came back. ``reason`` is what the clip itself shows (see
    clip_reason); the text is for the log only."""

    def __init__(self, detail: str = "", reason: str = "no_words"):
        super().__init__(detail)
        self.reason = reason


def _settings() -> tuple[str, str, str, str]:
    return (
        (os.getenv("GOOGLE_CLOUD_PROJECT") or "").strip(),
        (os.getenv("GOOGLE_SERVICE_ACCOUNT_JSON") or "").strip(),
        (os.getenv("GOOGLE_STT_LOCATION") or "us").strip(),
        (os.getenv("GOOGLE_STT_MODEL") or "chirp_3").strip(),
    )


def configured() -> bool:
    project, sa_json, _, _ = _settings()
    return bool(project and sa_json)


# ── Credentials (cached access token) ─────────────────────────────────────────

_creds = None


def _access_token_sync() -> str:
    global _creds
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    if _creds is None:
        _, sa_json, _, _ = _settings()
        _creds = service_account.Credentials.from_service_account_info(
            json.loads(sa_json),
            scopes=["https://www.googleapis.com/auth/cloud-platform"],
        )
    if not _creds.valid or (_creds.expiry and _creds.expiry.timestamp() - time.time() < 120):
        _creds.refresh(Request())
    return _creds.token


_clients: dict = {}


def http_client() -> httpx.AsyncClient:
    """One kept-open connection to Google for listening and speaking. Opening
    a new one for every clip costs three round trips before Google starts."""
    loop = asyncio.get_running_loop()
    client = _clients.get(loop)
    if client is None or client.is_closed:
        _clients.clear()
        client = _clients[loop] = httpx.AsyncClient(
            timeout=httpx.Timeout(60.0, connect=10.0),
            limits=httpx.Limits(keepalive_expiry=120),
        )
    return client


async def _access_token() -> str:
    return await asyncio.to_thread(_access_token_sync)


# ── Audio decoding ────────────────────────────────────────────────────────────

def decode_to_pcm16k(data: bytes) -> bytes:
    """Any common audio container → raw 16 kHz mono signed 16-bit PCM."""
    import av  # PyAV bundles its own FFmpeg libraries
    out = bytearray()
    with av.open(io.BytesIO(data), mode="r") as container:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError("no audio track")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
        for frame in container.decode(stream):
            for f in resampler.resample(frame):
                out += bytes(f.planes[0])[: f.samples * 2]
        for f in resampler.resample(None):
            out += bytes(f.planes[0])[: f.samples * 2]
    return bytes(out)


# Speech close to a phone peaks around -25 to -5 dB; a quiet room is about -50.
_NO_SOUND_DB = -60
_TOO_QUIET_DB = -40
_TOO_SHORT_SECONDS = 0.7
# A microphone the phone has cut off (a call, another app, the mic switch)
# gives exact zeros; a real room never does for most of a clip.
_CUT_OFF_SHARE = 0.9


def examine_pcm(pcm: bytes) -> tuple[str, str]:
    """(reason, log text) for a clip without words. Loudness and length only,
    never its content. Reasons match frontend/src/voice/voiceProblem.ts."""
    samples = array.array("h", pcm[: len(pcm) // 2 * 2])
    if sys.byteorder == "big":
        samples.byteswap()
    peak = max(max(samples), -min(samples)) if samples else 0
    db = 20 * math.log10(peak / 32768) if peak else -math.inf
    seconds = len(pcm) / _BYTES_PER_SECOND
    zeros = samples.count(0) / len(samples) if samples else 1.0
    if seconds < _TOO_SHORT_SECONDS:
        reason = "too_short"
    elif db <= _NO_SOUND_DB or zeros >= _CUT_OFF_SHARE:
        reason = "no_sound"
    elif db <= _TOO_QUIET_DB:
        reason = "too_quiet"
    else:
        reason = "no_words"
    return reason, f"{reason}, {seconds:.1f} s, peak {db:.0f} dB, {zeros:.0%} zeros"


def split_pcm(pcm: bytes, seconds: int = CHUNK_SECONDS) -> list[bytes]:
    size = seconds * _BYTES_PER_SECOND
    return [pcm[i:i + size] for i in range(0, len(pcm), size)] or [b""]


def language_codes(language: Optional[str]) -> list[str]:
    code = (language or "").strip().lower().replace("_", "-").split("-")[0]
    return [CHIRP3_LANGUAGES[code]] if code in CHIRP3_LANGUAGES else ["auto"]


# ── Google request ────────────────────────────────────────────────────────────

async def _recognize(client: httpx.AsyncClient, pcm: bytes, langs: list[str]) -> str:
    project, _, location, model = _settings()
    url = (f"https://{location}-speech.googleapis.com/v2/projects/{project}"
           f"/locations/{location}/recognizers/_:recognize")
    body = {
        "config": {
            "model": model,
            "languageCodes": langs,
            "explicitDecodingConfig": {
                "encoding": "LINEAR16",
                "sampleRateHertz": SAMPLE_RATE,
                "audioChannelCount": 1,
            },
            "features": {"enableAutomaticPunctuation": True},
        },
        "content": base64.b64encode(pcm).decode("ascii"),
    }
    token = await _access_token()
    resp = await client.post(url, json=body, headers={"Authorization": f"Bearer {token}"})
    if resp.status_code == 400 and langs != ["auto"] and "language" in resp.text.lower():
        # A language this model/region doesn't take — let Google detect it.
        logger.info("google stt: language %s refused, retrying with auto-detect", langs[0])
        return await _recognize(client, pcm, ["auto"])
    if resp.status_code >= 400:
        # Status only — the body can echo request details.
        raise RuntimeError(f"Google Speech-to-Text error {resp.status_code}")
    data = resp.json()
    parts = []
    for r in data.get("results", []) or []:
        alts = r.get("alternatives") or []
        if alts and alts[0].get("transcript"):
            parts.append(alts[0]["transcript"].strip())
    return " ".join(p for p in parts if p)


async def transcribe(audio_bytes: bytes, language: Optional[str], max_seconds: Optional[int] = None) -> str:
    """Return the transcript, or raise NoSpeech when nothing was said.
    With ``max_seconds`` only the start of a longer clip is sent to Google."""
    if not configured():
        raise SttNotConfigured("Google Speech-to-Text is not set up on the server")
    pcm = await asyncio.to_thread(decode_to_pcm16k, audio_bytes)
    if max_seconds:
        pcm = pcm[: max_seconds * _BYTES_PER_SECOND]
    if len(pcm) < _BYTES_PER_SECOND // 4:  # under a quarter of a second
        raise ValueError("audio too short")
    langs = language_codes(language)
    texts = []
    for piece in split_pcm(pcm):
        if piece:
            texts.append(await _recognize(http_client(), piece, langs))
    text = " ".join(t for t in texts if t).strip()
    if not text:
        reason, detail = await asyncio.to_thread(examine_pcm, pcm)
        raise NoSpeech(detail, reason)
    return text
