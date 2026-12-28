"""Central configuration — loaded once, imported everywhere.

All env-var reads live here. Feature modules import what they need.
Model identifiers are environment-driven; no hard-coded model strings
outside this file.
"""
import os
import logging
from pathlib import Path
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).parent.parent
load_dotenv(ROOT_DIR / ".env")

# ── Database ───────────────────────────────────────────────────────────────────
MONGO_URL         = os.environ["MONGO_URL"]
DB_NAME           = os.environ["DB_NAME"]
CORPUS_DB_NAME    = os.environ.get("CORPUS_DB_NAME", "bns-know-your-rights-gandhikar_db")

# ── LLM ───────────────────────────────────────────────────────────────────────
# AI keys are the company's own, read per provider in services/llm_client.py.
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
OPENAI_API_KEY    = os.environ.get("OPENAI_API_KEY", "")
# Google Gemini: a Gemini API key, or Vertex AI via the Google service
# account. See services/llm_client.py gemini_mode().
_GEMINI_FLAG = os.environ.get("GEMINI_USE_VERTEX", "").strip().lower()
_GEMINI_VERTEX = (
    _GEMINI_FLAG not in ("0", "false", "no", "off")
    and bool(os.environ.get("GOOGLE_CLOUD_PROJECT", "").strip())
    and bool(os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip())
)
GEMINI_CONFIGURED = _GEMINI_VERTEX or bool(os.environ.get("GEMINI_API_KEY", "").strip())
AI_CONFIGURED     = bool(GEMINI_CONFIGURED or ANTHROPIC_API_KEY or OPENAI_API_KEY)
# Legacy name, kept only so older imports and "is AI on?" checks keep working.
# It is a marker, never a real key — nothing may send it to a provider.
EMERGENT_LLM_KEY  = "configured" if AI_CONFIGURED else ""

# Default models per provider: (main, light). "light" is the cheaper, faster
# model used as the chat fallback and for small jobs (translation, parsing).
_DEFAULT_MODELS = {
    "gemini":    ("gemini-3.8-flash",  "gemini-3.5-flash-lite"),
    "anthropic": ("claude-sonnet-5-5", "claude-haiku-5-5"),
    "openai":    ("gpt-5.2",           "gpt-4o-mini"),
}


def _default_provider() -> str:
    """Google Gemini first (company choice, Dec 2026), then any other key set."""
    if GEMINI_CONFIGURED:
        return "gemini"
    if ANTHROPIC_API_KEY:
        return "anthropic"
    if OPENAI_API_KEY:
        return "openai"
    return "gemini"


# Server-side model config — clients never choose these
SERVER_CHAT_PROVIDER      = (os.getenv("CHAT_PROVIDER") or _default_provider()).strip().lower()
_MAIN, _LIGHT = _DEFAULT_MODELS.get(SERVER_CHAT_PROVIDER, _DEFAULT_MODELS["gemini"])
SERVER_CHAT_MODEL         = os.getenv("CHAT_MODEL")          or _MAIN
SERVER_CHAT_FALLBACK_MODEL = os.getenv("CHAT_FALLBACK_MODEL") or _LIGHT

# Light model for small background jobs (query parsing, short summaries,
# visitor translation). Same provider as chat.
LIGHT_PROVIDER = SERVER_CHAT_PROVIDER
LIGHT_MODEL    = os.getenv("LIGHT_MODEL") or SERVER_CHAT_FALLBACK_MODEL

# Secondary task-specific models (translation, document-scan vision). Kept
# separate from the main chat spec above since they run cheaper, task-tuned
# models — but still centralised here so no router hard-codes a model string.
# Default: the chat provider's light model.
TRANSLATE_PROVIDER = (os.getenv("TRANSLATE_PROVIDER") or SERVER_CHAT_PROVIDER).strip().lower()
TRANSLATE_MODEL    = os.getenv("TRANSLATE_MODEL") or _DEFAULT_MODELS.get(TRANSLATE_PROVIDER, _DEFAULT_MODELS["gemini"])[1]
SCAN_PROVIDER      = (os.getenv("SCAN_PROVIDER") or SERVER_CHAT_PROVIDER).strip().lower()
SCAN_MODEL         = os.getenv("SCAN_MODEL") or _DEFAULT_MODELS.get(SCAN_PROVIDER, _DEFAULT_MODELS["gemini"])[1]

# Advocate Studio's judgment research. Off unless ADVOCATE_RESEARCH_AI=true.
# Any provider with a key here works: gemini (default, Mumbai), anthropic, openai.
# RESEARCH_* writes the answer; RESEARCH_CHECK_* reads it against the judgments and
# may be another provider, so that one model does not mark its own work.
# Only the question and public judgments are sent, never the matter's documents.
# Claude and OpenAI models run outside India, and Claude Opus 5.6 needs 30-day data retention.
_RESEARCH_MODELS = {**{k: v[0] for k, v in _DEFAULT_MODELS.items()}, "anthropic": "claude-opus-5-6"}
RESEARCH_AI             = os.getenv("ADVOCATE_RESEARCH_AI", "false").strip().lower() == "true"
RESEARCH_PROVIDER       = (os.getenv("RESEARCH_PROVIDER") or SERVER_CHAT_PROVIDER).strip().lower()
RESEARCH_MODEL          = os.getenv("RESEARCH_MODEL") or (
    SERVER_CHAT_MODEL if RESEARCH_PROVIDER == SERVER_CHAT_PROVIDER else _RESEARCH_MODELS.get(RESEARCH_PROVIDER, ""))
RESEARCH_CHECK_PROVIDER = (os.getenv("RESEARCH_CHECK_PROVIDER") or RESEARCH_PROVIDER).strip().lower()
RESEARCH_CHECK_MODEL    = os.getenv("RESEARCH_CHECK_MODEL") or (
    RESEARCH_MODEL if RESEARCH_CHECK_PROVIDER == RESEARCH_PROVIDER else _RESEARCH_MODELS.get(RESEARCH_CHECK_PROVIDER, ""))

# ── Auth / JWT ─────────────────────────────────────────────────────────────────
JWT_SECRET   = os.environ["JWT_SECRET"]
JWT_ALG      = "HS256"
JWT_EXP_DAYS = 30

# ── Billing ────────────────────────────────────────────────────────────────────
STRIPE_API_KEY           = os.environ.get("STRIPE_API_KEY",           "")
STRIPE_WEBHOOK_SECRET    = os.environ.get("STRIPE_WEBHOOK_SECRET",    "")
RAZORPAY_KEY_ID          = os.environ.get("RAZORPAY_KEY_ID",          "")
RAZORPAY_KEY_SECRET      = os.environ.get("RAZORPAY_KEY_SECRET",      "")
RAZORPAY_WEBHOOK_SECRET  = os.environ.get("RAZORPAY_WEBHOOK_SECRET",  "")
RAZORPAY_ME_HANDLE       = os.environ.get("RAZORPAY_ME_HANDLE",       "calviltech")
RAZORPAY_ME_URL          = os.environ.get("RAZORPAY_ME_URL",          "https://razorpay.me/@calviltech")

PRO_PRICE_INR       = int(os.environ.get("PRO_PRICE_INR",   "9900"))
PRO_PRICE_LABEL     = os.environ.get("PRO_PRICE_LABEL",     "₹99")
PRO_PRICE_USD       = int(os.environ.get("PRO_PRICE_USD",   "500"))
PRO_PRICE_USD_LABEL = os.environ.get("PRO_PRICE_USD_LABEL", "$5")
PRO_FREE_SAMPLES    = int(os.environ.get("PRO_FREE_SAMPLES","5"))
DRAFTS_FREE         = int(os.environ.get("DRAFTS_FREE",     "1"))
# 28 Dec 2026: there is no paid plan. While this is off, every account is the
# same: no Pro badge, no Pro answers, no paywall, no question limit per person
# (guests included), and the payment endpoints refuse to start a payment.
# Pro marks already stored on accounts are kept, only ignored.
PRO_PLAN_ENABLED = os.environ.get("PRO_PLAN_ENABLED", "false").strip().lower() == "true"
# A limit without a paid plan would leave people with no way to write a second
# notice, so it needs both switches.
DRAFTS_LIMIT_ENABLED = PRO_PLAN_ENABLED and os.environ.get("DRAFTS_LIMIT_ENABLED", "false").strip().lower() == "true"


def drafts_remaining(used: int) -> int:
    """Free notices left. Never 0 while the limit is off (older apps show it)."""
    return max(0 if DRAFTS_LIMIT_ENABLED else 1, DRAFTS_FREE - used)


# ── Rate limits ────────────────────────────────────────────────────────────────
FREE_DAILY_QUERIES  = int(os.environ.get("FREE_DAILY_QUERIES",  "30"))
# Most AI uses (question, spoken question, read-aloud) one person can make in a
# day while there is no paid plan. 0 = no limit. Only against misuse.
PERSON_DAILY_LLM_CALLS = max(0, int(os.environ.get("PERSON_DAILY_LLM_CALLS", "0")))
# Sent to phone apps that still show "questions left today" or the guest limit.
UNLIMITED_FOR_OLD_APPS = 999
# Daily stop for the whole app. Off (28 Dec 2026): Ask is being tested without
# any question limit. Its own switch, so that an APP_DAILY_LLM_CALLS already set
# on a server does not bring the stop back.
APP_DAILY_CAP_ENABLED = os.environ.get("APP_DAILY_CAP_ENABLED", "false").strip().lower() == "true"
APP_DAILY_LLM_CALLS = int(os.environ.get("APP_DAILY_LLM_CALLS", "3000"))

# ── External APIs ──────────────────────────────────────────────────────────────
ECOURTS_TOKEN = os.getenv("ECOURTS_API_TOKEN", "")
ECOURTS_BASE  = os.getenv("ECOURTS_API_BASE",  "https://webapi.ecourtsindia.com")

# 24h cache on successful CNR lookups so a repeated hearing-date check does
# not re-hit the eCourts partner API. See services/court_data.py.
COURT_CNR_CACHE_TTL_S = int(os.getenv("COURT_CNR_CACHE_TTL_S", "86400"))

# Ops alert channels for the eCourts circuit breaker (see services/alerts.py).
# Both optional — leave blank to disable. Fill in later without a redeploy
# by editing backend/.env.
OPS_ALERT_EMAIL             = os.getenv("OPS_ALERT_EMAIL", "").strip()
OPS_ALERT_SLACK_WEBHOOK_URL = os.getenv("OPS_ALERT_SLACK_WEBHOOK_URL", "").strip()

# ── Language registry (22 official + English) ─────────────────────────────────
LANGUAGES = [
    {"code": "en",  "name": "English",    "native": "English",         "tts": "en-IN"},
    {"code": "hi",  "name": "Hindi",      "native": "हिन्दी",           "tts": "hi-IN"},
    {"code": "bn",  "name": "Bengali",    "native": "বাংলা",            "tts": "bn-IN"},
    {"code": "ta",  "name": "Tamil",      "native": "தமிழ்",            "tts": "ta-IN"},
    {"code": "te",  "name": "Telugu",     "native": "తెలుగు",           "tts": "te-IN"},
    {"code": "mr",  "name": "Marathi",    "native": "मराठी",            "tts": "mr-IN"},
    {"code": "gu",  "name": "Gujarati",   "native": "ગુજરાતી",          "tts": "gu-IN"},
    {"code": "kn",  "name": "Kannada",    "native": "ಕನ್ನಡ",            "tts": "kn-IN"},
    {"code": "ml",  "name": "Malayalam",  "native": "മലയാളം",           "tts": "ml-IN"},
    {"code": "pa",  "name": "Punjabi",    "native": "ਪੰਜਾਬੀ",           "tts": "pa-IN"},
    {"code": "or",  "name": "Odia",       "native": "ଓଡ଼ିଆ",            "tts": "or-IN"},
    {"code": "as",  "name": "Assamese",   "native": "অসমীয়া",           "tts": "as-IN"},
    {"code": "ur",  "name": "Urdu",       "native": "اردو",             "tts": "ur-IN"},
    {"code": "sd",  "name": "Sindhi",     "native": "سنڌي",             "tts": "sd-IN"},
    {"code": "ks",  "name": "Kashmiri",   "native": "کٲشُر",            "tts": "ks-IN"},
    {"code": "ne",  "name": "Nepali",     "native": "नेपाली",           "tts": "ne-NP"},
    {"code": "sa",  "name": "Sanskrit",   "native": "संस्कृतम्",         "tts": "sa-IN"},
    {"code": "kok", "name": "Konkani",    "native": "कोंकणी",           "tts": "kok-IN"},
    {"code": "mai", "name": "Maithili",   "native": "मैथिली",           "tts": "mai-IN"},
    {"code": "mni", "name": "Manipuri",   "native": "মৈতৈলোন্",         "tts": "mni-IN"},
    {"code": "sat", "name": "Santali",    "native": "ᱥᱟᱱᱛᱟᱲᱤ",          "tts": "sat-IN"},
    {"code": "doi", "name": "Dogri",      "native": "डोगरी",            "tts": "doi-IN"},
    {"code": "brx", "name": "Bodo",       "native": "बर'",              "tts": "brx-IN"},
]

# ── Feature Flags (server-controlled, read by /health/ready) ──────────────────
# Set to "false" / "0" to disable a subsystem without a redeploy.
FEATURE_CHAT   = os.getenv("FEATURE_CHAT",   "true").lower() not in ("false", "0", "off")
FEATURE_VOICE  = os.getenv("FEATURE_VOICE",  "true").lower() not in ("false", "0", "off")
FEATURE_FIR    = os.getenv("FEATURE_FIR",    "true").lower() not in ("false", "0", "off")
FEATURE_COURT  = os.getenv("FEATURE_COURT",  "true").lower() not in ("false", "0", "off")
FEATURE_VOTER  = os.getenv("FEATURE_VOTER",  "true").lower() not in ("false", "0", "off")
FEATURE_MISSING_PERSON = os.getenv("FEATURE_MISSING_PERSON", "true").lower() not in ("false", "0", "off")
FEATURE_BILLING = os.getenv("FEATURE_BILLING", "true").lower() not in ("false", "0", "off")

# ── Logging ────────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
