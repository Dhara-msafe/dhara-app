#!/usr/bin/env python3
"""
providers.py - the one place that turns text into vectors.

    openai : text-embedding-3-small, OPENAI_API_KEY               -> legal_chunks
    gemini : gemini-embedding-001 on Vertex AI, Mumbai (asia-south1) -> legal_chunks_gemini

Gemini ALWAYS goes through Vertex AI. A Google AI Studio key (GEMINI_API_KEY or
GOOGLE_API_KEY) is deliberately ignored: that route is the Gemini Developer API,
with different data terms and no Mumbai processing guarantee. Note that in the
backend's own llm_client.py such a key WINS over Vertex when set, so it must
never be put in the backend environment either.

Vertex credentials, first match wins:
    1. GOOGLE_SERVICE_ACCOUNT_JSON     the key's JSON text  (how the backend does it)
    2. GOOGLE_APPLICATION_CREDENTIALS  path to the key file (easiest on a laptop)
    3. gcloud auth application-default login

Gemini vectors use task types: RETRIEVAL_DOCUMENT for the corpus and
RETRIEVAL_QUERY for user questions, and are L2-normalised (vectors cut below
3072 dimensions are not normalised by the API).
"""
from __future__ import annotations

import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import load_dotenv
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / "backend" / ".env")

# Fixed map. Collections and index names are NOT taken from arguments or the
# environment, so no script can be pointed at another collection by mistake.
PROVIDERS: dict[str, dict] = {
    "openai": {
        "collection": "legal_chunks",
        "index": "legal_chunks_vec_idx",
        "model": "text-embedding-3-small",
        "dims": 1536,
        "usd_per_million": 0.02,
    },
    "gemini": {
        "collection": "legal_chunks_gemini",
        "index": "legal_chunks_gemini_vec_idx",
        "model": "gemini-embedding-001",
        "dims": 1536,
        "usd_per_million": 0.15,
    },
}

GEMINI_MAX_TEXTS      = 100      # texts per Vertex request
GEMINI_MAX_EST_TOKENS = 15_000   # Vertex allows 20,000 per request; chars/3 overestimates
GEMINI_WORKERS        = 8        # parallel requests if Vertex only takes one text each
RETRY_CODES           = {429, 500, 502, 503, 504}


def spec(provider: str) -> dict:
    if provider not in PROVIDERS:
        sys.exit(f"FAIL  unknown provider {provider!r}; use one of {', '.join(PROVIDERS)}")
    return PROVIDERS[provider]


def normalise(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vector))
    return [x / norm for x in vector] if norm else vector


def _status(exc: Exception):
    return getattr(exc, "code", None) or getattr(exc, "status_code", None)


def _retryable(exc: Exception) -> bool:
    if _status(exc) in RETRY_CODES:
        return True
    return type(exc).__name__ in {
        "RateLimitError", "APITimeoutError", "APIConnectionError", "InternalServerError",
        "ServerError", "ConnectionError", "ReadTimeout", "ConnectTimeout", "TimeoutError",
    }


_retry = retry(retry=retry_if_exception(_retryable),
               wait=wait_exponential(multiplier=2, min=2, max=60),
               stop=stop_after_attempt(6), reraise=True)

# --------------------------------------------------------------------------
# OpenAI
# --------------------------------------------------------------------------
_openai = None


def _openai_client():
    global _openai
    if _openai is None:
        key = os.environ.get("OPENAI_API_KEY", "").strip()
        if not key:
            sys.exit("FAIL  OPENAI_API_KEY missing from backend/.env")
        from openai import OpenAI
        _openai = OpenAI(api_key=key)
    return _openai


@_retry
def _openai_embed(texts: list[str]) -> list[list[float]]:
    s = PROVIDERS["openai"]
    resp = _openai_client().embeddings.create(model=s["model"], input=texts, dimensions=s["dims"])
    return [d.embedding for d in sorted(resp.data, key=lambda d: d.index)]


# --------------------------------------------------------------------------
# Gemini on Vertex AI
# --------------------------------------------------------------------------
_gemini = None
_gemini_single = False         # set once Vertex refuses multi-text requests
credential_source = "(not loaded yet)"


def vertex_settings() -> tuple[str, str]:
    project = os.environ.get("GOOGLE_CLOUD_PROJECT", "").strip()
    location = os.environ.get("GEMINI_LOCATION", "").strip() or "asia-south1"
    return project, location


def _gemini_credentials():
    scopes = ["https://www.googleapis.com/auth/cloud-platform"]
    raw = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
    path = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "").strip().strip('"').strip("'")
    from google.oauth2 import service_account
    if raw:
        info = json.loads(raw)
        creds = service_account.Credentials.from_service_account_info(info, scopes=scopes)
        return creds, f"GOOGLE_SERVICE_ACCOUNT_JSON ({info.get('client_email', '?')})"
    if path:
        p = Path(path).expanduser()
        if not p.is_file():
            sys.exit(f"FAIL  GOOGLE_APPLICATION_CREDENTIALS points to {p}, which is not a file")
        info = json.loads(p.read_text(encoding="utf-8"))
        if info.get("type") != "service_account":
            sys.exit(f"FAIL  {p.name} is not a service-account key (type={info.get('type')!r})")
        creds = service_account.Credentials.from_service_account_info(info, scopes=scopes)
        return creds, f"key file {p.name} ({info.get('client_email', '?')})"
    return None, "gcloud application-default login"


def _gemini_client():
    global _gemini, credential_source
    if _gemini is None:
        project, location = vertex_settings()
        if not project:
            sys.exit("FAIL  GOOGLE_CLOUD_PROJECT missing from backend/.env")
        # Keep the AI Studio route out of this process entirely.
        for name in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
            if os.environ.pop(name, None):
                print(f"  note: {name} is set and is being IGNORED - Vertex only")
        creds, credential_source = _gemini_credentials()
        from google import genai
        kwargs = {"vertexai": True, "project": project, "location": location}
        if creds is not None:
            kwargs["credentials"] = creds
        _gemini = genai.Client(**kwargs)
    return _gemini


@_retry
def _gemini_call(texts: list[str], task: str) -> list[list[float]]:
    from google.genai import types
    s = PROVIDERS["gemini"]
    resp = _gemini_client().models.embed_content(
        model=s["model"],
        contents=texts,
        config=types.EmbedContentConfig(task_type=task, output_dimensionality=s["dims"]),
    )
    vectors = [e.values for e in resp.embeddings]
    if len(vectors) != len(texts):
        raise RuntimeError(f"asked for {len(texts)} embeddings, Vertex returned {len(vectors)}")
    return vectors


def _batches(texts: list[str]):
    batch: list[int] = []
    est = 0
    for i, text in enumerate(texts):
        tokens = len(text) // 3 + 1
        if batch and (len(batch) >= GEMINI_MAX_TEXTS or est + tokens > GEMINI_MAX_EST_TOKENS):
            yield batch
            batch, est = [], 0
        batch.append(i)
        est += tokens
    if batch:
        yield batch


def _refuses_batches(exc: Exception, sample: str, task: str) -> bool:
    """A 400 on a multi-text request may just mean 'one text per request'.
    Prove it: if a single text works, batching was the problem."""
    if _status(exc) != 400:
        return False
    try:
        _gemini_call([sample], task)
        return True
    except Exception:
        return False


def _gemini_embed(texts: list[str], task: str) -> list[list[float]]:
    global _gemini_single
    out: list = [None] * len(texts)
    if not _gemini_single and len(texts) > 1:
        try:
            for idx in _batches(texts):
                for i, v in zip(idx, _gemini_call([texts[i] for i in idx], task)):
                    out[i] = normalise(v)
            return out
        except Exception as exc:
            if not _refuses_batches(exc, texts[0], task):
                raise
            _gemini_single = True
            print("\n  note: Vertex takes one text per request here - switching to "
                  f"{GEMINI_WORKERS} parallel requests")
    todo = [i for i, v in enumerate(out) if v is None]
    with ThreadPoolExecutor(max_workers=GEMINI_WORKERS) as pool:
        for i, vecs in zip(todo, pool.map(lambda j: _gemini_call([texts[j]], task), todo)):
            out[i] = normalise(vecs[0])
    return out


# --------------------------------------------------------------------------
# public
# --------------------------------------------------------------------------
def embed_documents(provider: str, texts: list[str]) -> list[list[float]]:
    spec(provider)
    if provider == "openai":
        return _openai_embed(texts)
    return _gemini_embed(texts, "RETRIEVAL_DOCUMENT")


def embed_query(provider: str, text: str) -> list[float]:
    spec(provider)
    if provider == "openai":
        return _openai_embed([text])[0]
    return _gemini_embed([text], "RETRIEVAL_QUERY")[0]


def describe(provider: str) -> str:
    s = spec(provider)
    if provider == "openai":
        return f"{s['model']} @ {s['dims']}d (OpenAI)"
    project, location = vertex_settings()
    return f"{s['model']} @ {s['dims']}d (Vertex AI, project {project or '?'}, {location})"
