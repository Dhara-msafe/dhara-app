"""Direct LLM client — talks to Anthropic and OpenAI with the company's own keys.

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


def provider_key(provider: str) -> str:
    """Return the configured key for a provider, or '' when it is not set."""
    env = _KEY_ENV.get((provider or "").lower())
    return (os.getenv(env) or "").strip() if env else ""


def llm_configured(provider: str = "anthropic") -> bool:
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

    def with_params(self, **kwargs: Any) -> "LlmChat":
        self.params.update(kwargs)
        return self

    # -- internals ------------------------------------------------------------

    def _key(self) -> str:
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

    def _extra(self) -> dict:
        out = {}
        if "temperature" in self.params:
            out["temperature"] = self.params["temperature"]
        return out

    # -- public ---------------------------------------------------------------

    async def send_message(self, msg: UserMessage) -> str:
        key = self._key()
        if self.provider == "anthropic":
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
        if self.provider == "anthropic":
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
