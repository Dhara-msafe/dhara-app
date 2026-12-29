"""The police complaint interview: no repeated questions, the same behaviour
in every language, and every answer in the letter."""
import asyncio
import os
import sys
from datetime import timedelta
from pathlib import Path

import pytest

for key, value in {
    "MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "dhara_qa_fir_short",
    "DEPLOYMENT_ENV": "preview", "JWT_SECRET": "x" * 40, "OUTBOUND_MODE": "simulate",
}.items():
    os.environ.setdefault(key, value)
sys.path.insert(0, str(Path(__file__).parent.parent))

import fir_engine as F  # noqa: E402
import fir_texts as T  # noqa: E402

AsyncMongoMockClient = pytest.importorskip("mongomock_motor").AsyncMongoMockClient
LANGS = ("en", "hi", "mr", "ta")
USER = {"name": "Asha Rao", "phone": "+919800000001"}
STORY = "Two men on a bike took my things near the bus stop and rode away."


class Chat:
    """One conversation with the real engine; only the AI and maps are replaced."""

    def __init__(self, monkeypatch, language="en", module="theft", user=USER, facts=None):
        async def extract(_narrative, _key, _known=None):
            return {"description": STORY, **(facts or {})}

        async def geocode(_lat, _lng):
            return "Ameerpet Metro Station, Hyderabad, 500016"

        async def draft(*_a, **_k):
            return "LETTER"

        monkeypatch.setattr(F, "extract_slots_llm", extract)
        monkeypatch.setattr(F, "reverse_geocode", geocode)
        monkeypatch.setattr(F, "generate_draft", draft)
        self.db = AsyncMongoMockClient()["t"]
        self.language, self.asked = language, []
        self.first = self.run(F.create_session(self.db, "u1", language, None, module, user=user))
        self.sid = self.first["session_id"]

    def run(self, coro):
        return asyncio.run(coro)

    def say(self, text=None, action=None, gps=None):
        r = self.run(F.process_turn(self.db, self.db, self.sid, text, gps, action, "x"))
        if r.get("stage") == "probe":
            self.asked.append(r["probe_key"])
        return r

    def session(self):
        return self.run(self.db.fir_sessions.find_one({"session_id": self.sid}))

    def start(self):
        self.say(action="continue_safe")
        return self.say(STORY)

    def finish(self, r, answers):
        while r["stage"] == "probe":
            r = self.say(answers[r["probe_key"]]) if r["probe_key"] in answers else self.say(action="skip")
        return r


@pytest.mark.parametrize("lang", LANGS)
def test_need_help_shows_emergency_numbers_in_every_language(monkeypatch, lang):
    c = Chat(monkeypatch, lang)
    r = c.say(c.first["quick_replies"][1])  # an older app sends the button's text
    assert r["show_emergency"] and "112" in [n["number"] for n in r["emergency_numbers"]]
    assert r["quick_actions"] == ["continue_safe", "exit"]


@pytest.mark.parametrize("lang", LANGS)
def test_story_is_kept_after_the_emergency_screen(monkeypatch, lang):
    c = Chat(monkeypatch, lang)
    c.say(action="continue_safe")
    told = "He is attacking me right now, please help me, he has a knife."
    r = c.say(told)
    assert r["show_emergency"]
    r = c.say(r["quick_replies"][0])
    assert r["stage"] == "probe"
    assert c.session()["status"] == "active"


@pytest.mark.parametrize("lang", LANGS)
@pytest.mark.parametrize("yes", [True, False])
def test_location_yes_and_no_work_in_every_language(monkeypatch, lang, yes):
    c = Chat(monkeypatch, lang)
    c.start()
    r = c.say("yesterday, 7 pm")
    assert r["probe_key"] == "probe_place_text" and r["gps_option"]
    r = c.say(gps={"lat": 17.4, "lng": 78.4})
    assert c.say(action="resume")["stage"] == "gps_confirm"  # reopening is not a "no"
    r = c.say(r["quick_replies"][0 if yes else 1])
    assert bool(c.session()["slots"]["incident_gps_address"]) is yes
    assert (r["probe_key"] == "probe_place_text") is (not yes)


@pytest.mark.parametrize("module", ["theft", "cybercrime", "domestic_violence", "posh", "consumer_fraud", "other"])
def test_nothing_is_asked_twice(monkeypatch, module):
    c = Chat(monkeypatch, module=module)
    answers = {"probe_theft_items": "phone and wallet", "probe_force_used": "Yes, force was used",
               "probe_injury": "Yes — injuries occurred", "probe_witnesses": "yes, some people",
               "probe_informant_phone": "9800000002", "probe_place_text": "Ameerpet, Hyderabad",
               "probe_consumer_company": "ShopKart", "probe_dv_children": "No children involved"}
    r = c.finish(c.start(), answers)
    assert r["stage"] == "read_back"
    assert len(c.asked) == len(set(c.asked)) <= 12
    assert "probe_informant_name" not in c.asked


def test_a_full_story_leaves_few_questions(monkeypatch):
    c = Chat(monkeypatch, facts={
        "incident_types": ["theft"], "incident_date": (F._today() - timedelta(days=1)).isoformat(),
        "incident_time": "7:30 PM", "incident_place": "Ameerpet metro, Hyderabad", "accused": "two men",
        "witnesses": "my friend Ravi", "injury": "no", "force_used": "yes", "theft_items": "gold chain"})
    c.finish(c.start(), {})
    assert c.asked == ["probe_evidence", "probe_informant_address"]
    assert "robbery" in c.session()["incident_types"]


def test_stolen_phone_number_is_not_used_as_the_contact(monkeypatch):
    c = Chat(monkeypatch)
    r = c.finish(c.start(), {"probe_theft_items": "my mobile phone"})
    assert "probe_informant_phone" in c.asked
    assert "9800000001" not in r["bot_message"]


def test_wrong_phone_number_is_asked_again_only_once(monkeypatch):
    c = Chat(monkeypatch, user=None)
    c.finish(c.start(), {"probe_informant_phone": "12345", "probe_informant_phone_retry": "9800000002"})
    assert c.asked.count("probe_informant_phone_retry") == 1
    assert c.session()["slots"]["informant_phone"] == "9800000002"


def test_guest_profile_is_not_used(monkeypatch):
    c = Chat(monkeypatch, user={"name": "Guest", "is_guest": True})
    c.finish(c.start(), {})
    assert "probe_informant_name" in c.asked


def test_no_money_lost_skips_the_transaction_question(monkeypatch):
    c = Chat(monkeypatch, module="cybercrime")
    c.finish(c.start(), {})
    assert "probe_transaction_ids" not in c.asked


def test_picked_type_is_kept(monkeypatch):
    c = Chat(monkeypatch, module="posh", facts={"incident_types": ["sexual_harassment"]})
    c.finish(c.start(), {})
    assert {"probe_posh_employer", "probe_posh_role", "probe_posh_icc"} <= set(c.asked)


def test_reopening_the_check_screen_does_not_write_the_letter(monkeypatch):
    c = Chat(monkeypatch)
    c.finish(c.start(), {})
    r = c.say(action="resume")
    assert r["stage"] == "read_back" and not r.get("draft")
    assert c.say(r["quick_replies"][0])["draft"] == "LETTER"


@pytest.mark.parametrize("lang", LANGS)
def test_edit_button_works_in_every_language(monkeypatch, lang):
    c = Chat(monkeypatch, lang)
    r = c.finish(c.start(), {})
    assert c.say(r["quick_replies"][1])["stage"] == "correction"


def test_reopening_the_safety_question_asks_it_again(monkeypatch):
    c = Chat(monkeypatch)
    assert c.say(action="resume")["quick_actions"] == ["continue_safe", "not_safe"]


@pytest.mark.parametrize("lang", ("hi", "mr", "ta"))
def test_buttons_are_translated_and_stored_in_english(monkeypatch, lang):
    c = Chat(monkeypatch, lang, facts={"incident_types": ["assault"]}, module="other")
    r = c.start()
    while r["probe_key"] != "probe_injury":
        r = c.say(action="skip") if r.get("skip_label") else c.say("Ameerpet, Hyderabad")
    assert r["quick_replies"][0] == T.REPLIES["Yes — injuries occurred"][lang]
    c.say(r["quick_replies"][1])
    assert c.session()["slots"]["injury"] == "no"


def test_every_button_and_detail_has_all_languages():
    for q in F.PROBE_Q.values():
        for text in [*q.get("quick_replies", []), q.get("skip_label")]:
            assert not text or set(T.REPLIES[text]) == {"hi", "mr", "ta"}, text
    assert all(set(names) == set(LANGS) for _s, _i, names in T.DETAILS)


@pytest.mark.parametrize("text,day,time", [
    ("20/12/2026, 7:30 pm", "20/12/2026", "7:30 pm"), ("20.12.2026", "20.12.2026", None),
    ("20/12/2026 20:00", "20/12/2026", "20:00"), ("yesterday around 7 pm", "yesterday", "7 pm"),
    ("last Monday", "last Monday", None), ("12 December 2026", "12 December 2026", None),
    ("कल शाम 7 बजे", "कल", "शाम 7 बजे"), ("நேற்று மாலை 7 மணி", "நேற்று", "மாலை 7 மணி"),
])
def test_date_and_time_in_one_answer(text, day, time):
    assert F._split_date_time(text) == (day, time)


def test_relative_dates_become_real_dates():
    y = (F._today() - timedelta(days=1)).strftime("%d %B %Y")
    assert F._absolute_date("yesterday") == F._absolute_date("कल") == y
    assert F._absolute_date("last night") == f"{y}, night"
    assert F._absolute_date("last Monday") == "last Monday"


def test_unknown_answers_do_not_drop_law_sections():
    assert not F._said_no(None) and not F._said_no("yes") and F._said_no("no")


def test_every_answer_reaches_the_letter():
    slots = {slot: f"value-{slot}" for slot, _i, _n in T.DETAILS}
    slots.update(description="Something happened.", incident_place_text="Bus stop, Hyderabad",
                 incident_gps_address="Ameerpet, Hyderabad, 500016")
    letter = F._fallback_draft(slots, "x", "x", "today", F._place_text(slots))
    assert all(f"value-{slot}" in letter for slot, _i, _n in T.DETAILS)
    assert "Bus stop, Hyderabad (location shared: Ameerpet" in letter
    assert "Police Station: ____" in letter


def test_pdf_embeds_hindi_and_tamil_fonts():
    from fir_pdf import build_fir_pdf
    pdf = build_fir_pdf("शिकायत <b> & ₹\nபுகார்\n\n⚠️ Note", [{"filename": "a&b.jpg", "caption": "<बिल>"}])
    assert pdf.startswith(b"%PDF") and b"HindMadurai" in pdf and b"Hind-Regular" in pdf


def test_the_complaint_keeps_the_persons_own_words(monkeypatch):
    """The AI's shorter version of a story turned "my phone" into "a phone"."""
    c = Chat(monkeypatch, "ta", facts={"description": "பையிலிருந்து போன் திருடப்பட்டது."})
    told = "நேற்று மாலை என் பையிலிருந்து என் கருப்பு போன் திருடப்பட்டது."
    c.say(action="continue_safe")
    c.say(told)
    assert c.session()["slots"]["description"] == told


def test_a_very_long_story_is_cut_between_words():
    text = F._own_words("word " * 1000)
    assert len(text) <= 2003 and text.endswith("word...")
