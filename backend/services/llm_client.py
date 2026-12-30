"""Direct LLM client — talks to Google Gemini, Anthropic and OpenAI with the company's own keys.

This replaces the `emergentintegrations.llm.chat` library. It keeps the same
small surface the rest of the backend already uses, so routers did not have to
change beyond their import line:

    chat = LlmChat(api_key=..., session_id=..., system_message=...) \
        .with_model("anthropic", "claude-haiku-4-5") \
        .with_params(max_tokens=600)
    text = await chat.send_message(UserMessage(text="..."))
    async for ev in chat.stream_message(UserMessage(text="...")):
        if isinstance(ev, TextDelta): ...
        elif isinstance(ev, StreamDone): break

Keys are read from the environment, per provider:
    ANTHROPIC_API_KEY   — for provider "anthropic"
    OPENAI_API_KEY      — for provider "openai"
    provider "gemini" (Google) — either of:
      * Vertex AI with the Google service account (always preferred):
        GOOGLE_CLOUD_PROJECT + GOOGLE_SERVICE_ACCOUNT_JSON (the account needs
        the "Vertex AI User" role). Region: GEMINI_LOCATION
        (default asia-south1 = Mumbai).
      * GEMINI_API_KEY (Google AI Studio) only when the service account is not
        set up, or GEMINI_USE_VERTEX=false.

The `api_key` argument is accepted for backward compatibility and ignored:
one key can no longer serve every provider. If the key for the requested
provider is missing, the call raises `LLMNotConfigured` — the backend still
starts, and only the AI features report an error.
"""
from __future__ import annotations

import base64
import os
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, List, Optional

DEFAULT_MAX_TOKENS = int(os.getenv("LLM_DEFAULT_MAX_TOKENS", "4096"))

_KEY_ENV = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
}


class LLMNotConfigured(RuntimeError):
    """Raised when the key for the requested provider is not set."""


# ── Google Gemini settings ────────────────────────────────────────────────────

def _env(name: str) -> str:
    return (os.getenv(name) or "").strip()


def gemini_mode() -> str:
    """'vertex', 'api_key' or '' (not configured)."""
    # Vertex AI (Mumbai, service account) always wins when it is set up, even
    # if someone later adds a GEMINI_API_KEY. The key is only a fallback for a
    # server without the service account, or when GEMINI_USE_VERTEX=false.
    off = _env("GEMINI_USE_VERTEX").lower() in ("0", "false", "no", "off")
    has_vertex = bool(_env("GOOGLE_CLOUD_PROJECT") and _env("GOOGLE_SERVICE_ACCOUNT_JSON"))
    if has_vertex and not off:
        return "vertex"
    if _env("GEMINI_API_KEY"):
        return "api_key"
    return ""


def gemini_location() -> str:
    return _env("GEMINI_LOCATION") or "asia-south1"


_gemini_clients: dict = {}


def _gemini_client():
    """One cached google-genai client per (mode, location)."""
    from google import genai
    mode = gemini_mode()
    if not mode:
        raise LLMNotConfigured(
            "Gemini is not set up — add GOOGLE_CLOUD_PROJECT + GOOGLE_SERVICE_ACCOUNT_JSON "
            "(Vertex AI) or GEMINI_API_KEY"
        )
    cache_key = (mode, gemini_location() if mode == "vertex" else "")
    client = _gemini_clients.get(cache_key)
    if client is None:
        if mode == "vertex":
            import json
            from google.oauth2 import service_account
            creds = service_account.Credentials.from_service_account_info(
                json.loads(_env("GOOGLE_SERVICE_ACCOUNT_JSON")),
                scopes=["https://www.googleapis.com/auth/cloud-platform"],
            )
            client = genai.Client(
                vertexai=True,
                project=_env("GOOGLE_CLOUD_PROJECT"),
                location=gemini_location(),
                credentials=creds,
            )
        else:
            client = genai.Client(api_key=_env("GEMINI_API_KEY"))
        _gemini_clients[cache_key] = client
    return client


def provider_key(provider: str) -> str:
    """Return the configured key for a provider, or '' when it is not set.

    For "gemini" this returns a marker ("vertex" / "api_key"), never a secret.
    """
    provider = (provider or "").lower()
    if provider == "gemini":
        return gemini_mode()
    env = _KEY_ENV.get(provider)
    return (os.getenv(env) or "").strip() if env else ""


def llm_configured(provider: str = "gemini") -> bool:
    return bool(provider_key(provider))


# ── Message / event types ─────────────────────────────────────────────────────

@dataclass
class ImageContent:
    image_base64: str


@dataclass
class UserMessage:
    text: str = ""
    file_contents: Optional[List[ImageContent]] = None


@dataclass
class TextDelta:
    content: str


@dataclass
class StreamDone:
    content: str = ""


def _media_type(b64: str) -> str:
    """Best-effort image type from the first bytes of a base64 payload."""
    try:
        head = base64.b64decode(b64[:32] + "=" * (-len(b64[:32]) % 4))
    except Exception:
        return "image/jpeg"
    if head.startswith(b"\x89PNG"):
        return "image/png"
    if head.startswith(b"GIF8"):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return "image/jpeg"


def _strip_data_url(b64: str) -> str:
    if b64.startswith("data:") and "," in b64:
        return b64.split(",", 1)[1]
    return b64


# ── Chat ──────────────────────────────────────────────────────────────────────

@dataclass
class LlmChat:
    api_key: str = ""            # ignored — see module docstring
    session_id: str = ""
    system_message: str = ""
    provider: str = "anthropic"
    model: str = ""
    params: dict = field(default_factory=dict)
    _history: list = field(default_factory=list, repr=False)

    def with_model(self, provider: str, model: str) -> "LlmChat":
        self.provider = (provider or "").lower()
        self.model = model
        return self

    def with_history(self, turns: list) -> "LlmChat":
        """Earlier user/assistant turns, oldest first, before the next message."""
        self._history = [dict(t) for t in turns or []]
        return self

    def with_params(self, **kwargs: Any) -> "LlmChat":
        self.params.update(kwargs)
        return self

    # -- internals ------------------------------------------------------------

    def _key(self) -> str:
        if self.provider == "gemini":
            mode = gemini_mode()
            if not mode:
                raise LLMNotConfigured(
                    "Gemini is not set up — AI features are off until the Google "
                    "service account (Vertex AI) or GEMINI_API_KEY is added"
                )
            return mode
        if self.provider not in _KEY_ENV:
            raise LLMNotConfigured(f"Unsupported LLM provider: {self.provider!r}")
        key = provider_key(self.provider)
        if not key:
            raise LLMNotConfigured(
                f"{_KEY_ENV[self.provider]} is not set — AI features are off until it is added"
            )
        return key

    def _max_tokens(self) -> int:
        return int(self.params.get("max_tokens") or DEFAULT_MAX_TOKENS)

    def _anthropic_content(self, msg: UserMessage) -> Any:
        if not msg.file_contents:
            return msg.text
        parts: list = []
        for f in msg.file_contents:
            data = _strip_data_url(f.image_base64)
            parts.append({
                "type": "image",
                "source": {"type": "base64", "media_type": _media_type(data), "data": data},
            })
        parts.append({"type": "text", "text": msg.text})
        return parts

    def _openai_content(self, msg: UserMessage) -> Any:
        if not msg.file_contents:
            return msg.text
        parts: list = [{"type": "text", "text": msg.text}]
        for f in msg.file_contents:
            data = _strip_data_url(f.image_base64)
            parts.append({
                "type": "image_url",
                "image_url": {"url": f"data:{_media_type(data)};base64,{data}"},
            })
        return parts

    def _gemini_parts(self, msg: UserMessage) -> list:
        from google.genai import types
        parts: list = []
        for f in msg.file_contents or []:
            data = _strip_data_url(f.image_base64)
            parts.append(types.Part.from_bytes(
                data=base64.b64decode(data), mime_type=_media_type(data)))
        parts.append(types.Part.from_text(text=msg.text or ""))
        return parts

    def _gemini_contents(self) -> list:
        """History in Gemini's shape: roles 'user' / 'model'."""
        from google.genai import types
        out = []
        for turn in self._history:
            role = "model" if turn["role"] == "assistant" else "user"
            parts = turn["content"] if isinstance(turn["content"], list) else [
                types.Part.from_text(text=turn["content"] or "")]
            out.append(types.Content(role=role, parts=parts))
        return out

    def _gemini_config(self):
        from google.genai import types
        kwargs: dict = {"max_output_tokens": self._max_tokens()}
        if self.system_message:
            kwargs["system_instruction"] = self.system_message
        if "temperature" in self.params:
            kwargs["temperature"] = self.params["temperature"]
        # Thinking makes answers slower and eats the output budget; legal
        # answers here are grounded in the retrieved sections, so keep it low.
        level = _env("GEMINI_THINKING_LEVEL") or "low"
        if level.lower() not in ("default", "off", "none"):
            try:
                kwargs["thinking_config"] = types.ThinkingConfig(thinking_level=level)
            except Exception:
                pass
        return types.GenerateContentConfig(**kwargs)

    def _extra(self) -> dict:
        out = {}
        if "temperature" in self.params:
            out["temperature"] = self.params["temperature"]
        return out

    # -- public ---------------------------------------------------------------

    async def send_message(self, msg: UserMessage) -> str:
        key = self._key()
        if self.provider == "gemini":
            client = _gemini_client()
            self._history.append({"role": "user", "content": self._gemini_parts(msg)})
            resp = await client.aio.models.generate_content(
                model=self.model, contents=self._gemini_contents(),
                config=self._gemini_config())
            text = resp.text or ""
        elif self.provider == "anthropic":
            from anthropic import AsyncAnthropic
            client = AsyncAnthropic(api_key=key)
            self._history.append({"role": "user", "content": self._anthropic_content(msg)})
            kwargs = dict(model=self.model, max_tokens=self._max_tokens(),
                          messages=self._history, **self._extra())
            if self.system_message:
                kwargs["system"] = self.system_message
            resp = await client.messages.create(**kwargs)
            text = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")
        else:
            from openai import AsyncOpenAI
            client = AsyncOpenAI(api_key=key)
            self._history.append({"role": "user", "content": self._openai_content(msg)})
            messages = ([{"role": "system", "content": self.system_message}]
                        if self.system_message else []) + self._history
            resp = await client.chat.completions.create(
                model=self.model, messages=messages,
                max_tokens=self._max_tokens(), **self._extra())
            text = resp.choices[0].message.content or ""
        self._history.append({"role": "assistant", "content": text})
        return text

    async def stream_message(self, msg: UserMessage) -> AsyncIterator[Any]:
        key = self._key()
        full = ""
        if self.provider == "gemini":
            client = _gemini_client()
            self._history.append({"role": "user", "content": self._gemini_parts(msg)})
            stream = await client.aio.models.generate_content_stream(
                model=self.model, contents=self._gemini_contents(),
                config=self._gemini_config())
            async for chunk in stream:
                piece = chunk.text or ""
                if piece:
                    full += piece
                    yield TextDelta(content=piece)
        elif self.provider == "anthropic":
            from anthropic import AsyncAnthropic
            client = AsyncAnthropic(api_key=key)
            self._history.append({"role": "user", "content": self._anthropic_content(msg)})
            kwargs = dict(model=self.model, max_tokens=self._max_tokens(),
                          messages=self._history, **self._extra())
            if self.system_message:
                kwargs["system"] = self.system_message
            async with client.messages.stream(**kwargs) as stream:
                async for piece in stream.text_stream:
                    if piece:
                        full += piece
                        yield TextDelta(content=piece)
        else:
            from openai import AsyncOpenAI
            client = AsyncOpenAI(api_key=key)
            self._history.append({"role": "user", "content": self._openai_content(msg)})
            messages = ([{"role": "system", "content": self.system_message}]
                        if self.system_message else []) + self._history
            stream = await client.chat.completions.create(
                model=self.model, messages=messages,
                max_tokens=self._max_tokens(), stream=True, **self._extra())
            async for chunk in stream:
                piece = (chunk.choices[0].delta.content or "") if chunk.choices else ""
                if piece:
                    full += piece
                    yield TextDelta(content=piece)
        self._history.append({"role": "assistant", "content": full})
        yield StreamDone(content=full)


# ── Central model choice for direct LlmChat callers ───────────────────────────

def main_model() -> tuple[str, str]:
    """(provider, model) for the main chat model, the same one Ask uses.

    Read from the gateway on every call, not from the settings: the model named
    there may not be offered in our region, and then the server switches to
    another one when it starts (ai_gateway.probe_models)."""
    from services.ai_gateway import PRIMARY
    return PRIMARY.provider, PRIMARY.model


def light_model() -> tuple[str, str]:
    """(provider, model) for the cheaper model used for small jobs."""
    from config.settings import LIGHT_PROVIDER, LIGHT_MODEL
    return LIGHT_PROVIDER, LIGHT_MODEL
