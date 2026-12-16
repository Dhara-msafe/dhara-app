"""Google Gemini provider in services/llm_client.py (Dec 2026).

No network: the google-genai client is replaced by a fake that records the
request and returns canned text. Checks that
  * Vertex AI is picked when the Google service account settings are present,
    and the AI Studio key only otherwise;
  * system prompt, history roles (user/model), images and max tokens are sent
    in Gemini's shape;
  * streaming yields TextDelta pieces then StreamDone;
  * settings default to Gemini models when Gemini is the configured provider.

Run standalone:
    DB_NAME=dhara_qa_test MONGO_URL=mongodb://localhost:1 JWT_SECRET=dummy \
    python3 backend/tests/test_gemini_provider.py
"""
import asyncio
import base64
import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DB_NAME", "dhara_qa_test")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:1")
os.environ.setdefault("JWT_SECRET", "dummy")

from services import llm_client  # noqa: E402
from services.llm_client import LlmChat, UserMessage, TextDelta, StreamDone, ImageContent  # noqa: E402

_AI_ENV = ("GEMINI_API_KEY", "GEMINI_USE_VERTEX", "GOOGLE_CLOUD_PROJECT",
           "GOOGLE_SERVICE_ACCOUNT_JSON", "CHAT_PROVIDER", "CHAT_MODEL",
           "CHAT_FALLBACK_MODEL", "ANTHROPIC_API_KEY", "OPENAI_API_KEY",
           "TRANSLATE_PROVIDER", "TRANSLATE_MODEL", "SCAN_PROVIDER", "SCAN_MODEL",
           "LIGHT_MODEL")


def _clean_env(**values):
    for k in _AI_ENV:
        os.environ.pop(k, None)
    os.environ.update(values)


class _Chunk:
    def __init__(self, text):
        self.text = text


class _FakeModels:
    def __init__(self, calls):
        self.calls = calls

    async def generate_content(self, model, contents, config):
        self.calls.append(("send", model, contents, config))
        return _Chunk("Namaste from Gemini")

    async def generate_content_stream(self, model, contents, config):
        self.calls.append(("stream", model, contents, config))

        async def gen():
            for piece in ("Hello ", "", "world"):
                yield _Chunk(piece)
        return gen()


class _FakeClient:
    def __init__(self):
        self.calls = []

        class _Aio:
            pass
        self.aio = _Aio()
        self.aio.models = _FakeModels(self.calls)


def test_mode_selection():
    _clean_env()
    assert llm_client.gemini_mode() == ""
    _clean_env(GEMINI_API_KEY="k")
    assert llm_client.gemini_mode() == "api_key"
    _clean_env(GOOGLE_CLOUD_PROJECT="p", GOOGLE_SERVICE_ACCOUNT_JSON="{}")
    assert llm_client.gemini_mode() == "vertex"
    # Vertex is pinned: a key added later does not take over...
    _clean_env(GEMINI_API_KEY="k", GOOGLE_CLOUD_PROJECT="p", GOOGLE_SERVICE_ACCOUNT_JSON="{}")
    assert llm_client.gemini_mode() == "vertex"
    _clean_env(GEMINI_API_KEY="k", GOOGLE_CLOUD_PROJECT="p",
               GOOGLE_SERVICE_ACCOUNT_JSON="{}", GEMINI_USE_VERTEX="true")
    assert llm_client.gemini_mode() == "vertex"
    # ...only GEMINI_USE_VERTEX=false hands over to the key.
    _clean_env(GEMINI_API_KEY="k", GOOGLE_CLOUD_PROJECT="p",
               GOOGLE_SERVICE_ACCOUNT_JSON="{}", GEMINI_USE_VERTEX="false")
    assert llm_client.gemini_mode() == "api_key"
    _clean_env(GOOGLE_CLOUD_PROJECT="p", GOOGLE_SERVICE_ACCOUNT_JSON="{}", GEMINI_USE_VERTEX="false")
    assert llm_client.gemini_mode() == ""
    _clean_env(GEMINI_API_KEY="secret")
    assert llm_client.provider_key("gemini") == "api_key"  # a marker, never the key
    _clean_env()


def test_not_configured_raises():
    _clean_env()
    chat = LlmChat(system_message="s").with_model("gemini", "gemini-3.8-flash")
    try:
        asyncio.run(chat.send_message(UserMessage(text="hi")))
    except llm_client.LLMNotConfigured:
        return
    raise AssertionError("expected LLMNotConfigured")


def test_send_and_history(monkeypatch=None):
    _clean_env(GEMINI_API_KEY="k")
    fake = _FakeClient()
    orig = llm_client._gemini_client
    llm_client._gemini_client = lambda: fake
    try:
        chat = (LlmChat(system_message="You are DHARA.")
                .with_model("gemini", "gemini-3.8-flash").with_params(max_tokens=123, temperature=0.2))
        png = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 40).decode()
        out = asyncio.run(chat.send_message(UserMessage(text="first", file_contents=[ImageContent(png)])))
        assert out == "Namaste from Gemini"
        asyncio.run(chat.send_message(UserMessage(text="second")))
        _, model, contents, config = fake.calls[-1]
        assert model == "gemini-3.8-flash"
        assert [c.role for c in contents] == ["user", "model", "user"]
        assert contents[0].parts[0].inline_data.mime_type == "image/png"
        assert contents[0].parts[-1].text == "first"
        assert contents[1].parts[0].text == "Namaste from Gemini"
        assert config.system_instruction == "You are DHARA."
        assert config.max_output_tokens == 123
        assert config.temperature == 0.2
    finally:
        llm_client._gemini_client = orig
        _clean_env()


def test_stream():
    _clean_env(GEMINI_API_KEY="k")
    fake = _FakeClient()
    orig = llm_client._gemini_client
    llm_client._gemini_client = lambda: fake

    async def run():
        chat = LlmChat(system_message="s").with_model("gemini", "gemini-3.8-flash")
        events = [ev async for ev in chat.stream_message(UserMessage(text="q"))]
        return chat, events
    try:
        chat, events = asyncio.run(run())
        deltas = [e.content for e in events if isinstance(e, TextDelta)]
        assert deltas == ["Hello ", "world"]
        assert isinstance(events[-1], StreamDone) and events[-1].content == "Hello world"
        assert chat._history[-1] == {"role": "assistant", "content": "Hello world"}
    finally:
        llm_client._gemini_client = orig
        _clean_env()


def _settings(**env):
    _clean_env(**env)
    import config.settings as s
    return importlib.reload(s)


def test_settings_defaults():
    s = _settings(GOOGLE_CLOUD_PROJECT="p", GOOGLE_SERVICE_ACCOUNT_JSON="{}")
    assert s.AI_CONFIGURED and s.EMERGENT_LLM_KEY == "configured"
    assert (s.SERVER_CHAT_PROVIDER, s.SERVER_CHAT_MODEL, s.SERVER_CHAT_FALLBACK_MODEL) == \
        ("gemini", "gemini-3.8-flash", "gemini-3.5-flash-lite")
    assert (s.TRANSLATE_PROVIDER, s.TRANSLATE_MODEL) == ("gemini", "gemini-3.5-flash-lite")
    assert (s.SCAN_PROVIDER, s.SCAN_MODEL) == ("gemini", "gemini-3.5-flash-lite")
    s = _settings(GOOGLE_CLOUD_PROJECT="p", GOOGLE_SERVICE_ACCOUNT_JSON="{}", CHAT_MODEL="gemini-x")
    assert s.SERVER_CHAT_MODEL == "gemini-x"
    s = _settings(ANTHROPIC_API_KEY="a")
    assert (s.SERVER_CHAT_PROVIDER, s.SERVER_CHAT_MODEL) == ("anthropic", "claude-sonnet-5-5")
    s = _settings()
    assert not s.AI_CONFIGURED and s.EMERGENT_LLM_KEY == ""
    _clean_env()
    importlib.reload(s)


def test_probe_switches_to_model_offered_in_region():
    """Main model 404s in the region -> the next candidate that answers
    becomes the main chat model; the fallback is unchanged."""
    _clean_env(GOOGLE_CLOUD_PROJECT="p", GOOGLE_SERVICE_ACCOUNT_JSON="{}")
    import config.settings as s
    importlib.reload(s)
    import services.ai_gateway as gw
    gw = importlib.reload(gw)

    class _NotFound(Exception):
        pass

    class _Models:
        async def generate_content(self, model, contents, config):
            if model in ("gemini-3.8-flash", "gemini-3.7-flash"):
                raise _NotFound("404 NOT_FOUND. Publisher model ... was not found")
            return _Chunk("OK")

    class _Client:
        def __init__(self):
            class _Aio:
                pass
            self.aio = _Aio()
            self.aio.models = _Models()

    orig = llm_client._gemini_client
    llm_client._gemini_client = lambda: _Client()
    try:
        res = asyncio.run(gw.probe_models())
        assert res["primary"]["ok"] and res["primary"]["model"] == "gemini-3.6-flash"
        assert res["primary"]["switched_from"] == "gemini-3.8-flash"
        assert gw.current_chat_model() == "gemini-3.6-flash"
        assert gw.build_chat("x", "s").model == "gemini-3.6-flash"   # default arg sees the switch
        assert gw.FALLBACK.model == "gemini-3.5-flash-lite"
        # A model set by hand is never replaced.
        os.environ["CHAT_MODEL"] = "gemini-3.8-flash"
        importlib.reload(s)
        gw = importlib.reload(gw)
        res = asyncio.run(gw.probe_models())
        assert not res["primary"]["ok"] and gw.current_chat_model() == "gemini-3.8-flash"
    finally:
        llm_client._gemini_client = orig
        _clean_env()
        importlib.reload(s)
        importlib.reload(gw)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("PASS", name)
