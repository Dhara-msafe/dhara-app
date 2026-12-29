"""The AI never reads the person's name, address or phone for a complaint."""
import asyncio

import fir_engine as F
from services.private_details import PrivateDetails, unknown_code

NAME, HOME, PHONE = "Asha Example", "12 Test Road, Pune 411001", "9876543210"
SLOTS = {
    "informant_name": NAME, "informant_address": HOME, "informant_phone": PHONE,
    "description": f"I am {NAME}. Two men took my phone near my house. They called from 98765 43211 and paid to thief@upi.",
    "incident_date": "20 December 2026", "incident_time": "19:00", "incident_place_text": "Main market, Pune",
    "witnesses": "Neighbour 9123456780", "force_used": "no", "injury": "no",
}
SECRETS = (NAME, HOME, PHONE, "98765 43211", "9123456780", "thief@upi")


class FakeChat:
    """Stands in for the AI: keeps what it was sent and answers with `reply`."""
    sent: list = []
    reply = staticmethod(lambda text: text)

    def __init__(self, **kw):
        self.system = kw.get("system_message", "")

    def with_model(self, *a):
        return self

    def with_params(self, **k):
        return self

    async def send_message(self, message):
        FakeChat.sent.append(self.system + message.text)
        return FakeChat.reply(message.text)


def _use(monkeypatch, reply):
    FakeChat.sent, FakeChat.reply = [], staticmethod(reply)
    monkeypatch.setattr(F, "LlmChat", FakeChat)
    monkeypatch.setattr(F, "main_model", lambda: ("gemini", "x"))
    monkeypatch.setattr(F, "light_model", lambda: ("gemini", "x"))


def test_letter_request_has_no_private_detail_and_the_letter_has_them_all(monkeypatch):
    _use(monkeypatch, lambda prompt: prompt + "\n--- HINDI TRANSLATION ---\n"
         + "\n".join(F._translated_heads(SLOTS, ["theft"], "hi")) + "\nPRIVATE_NAME_1 PRIVATE_PHONE_1 PRIVATE\\_ADDRESS_1 NALSA 15100")
    letter = asyncio.run(F.generate_draft(SLOTS, [], [], "hi", "Hindi", "k", ["theft"]))
    assert len(FakeChat.sent) == 1
    assert not [s for s in SECRETS if s in FakeChat.sent[0]]
    assert all(s in letter for s in SECRETS)
    assert "PRIVATE" not in letter.split("TRANSLATION ---")[1]


def test_a_letter_that_lost_or_invented_a_code_is_replaced(monkeypatch):
    for bad in (lambda p: "Subject only", lambda p: p + " PRIVATE_PHONE_9"):
        _use(monkeypatch, bad)
        letter = asyncio.run(F.generate_draft(SLOTS, [], [], "en", "English", "k", ["theft"]))
        assert "PRIVATE_" not in letter and NAME in letter and PHONE in letter


def test_story_is_read_without_numbers(monkeypatch):
    _use(monkeypatch, lambda t: '{"scammer_contact": "PRIVATE_PHONE_1", "accused": "PRIVATE_NAME_7", "incident_place": "market"}')
    out = asyncio.run(F.extract_slots_llm("A man called me from +91 98765 43211 at the market on 28-12-2026", "k", {}))
    assert "43211" not in FakeChat.sent[0] and "28-12-2026" in FakeChat.sent[0]
    assert out == {"scammer_contact": "+91 98765 43211", "accused": None, "incident_place": "market"}


def test_corrections_of_own_details(monkeypatch):
    for said, field, value in [
        ("My name is Meera Sample", "informant_name", "Meera Sample"),
        ("my name should be Meera Sample, not Asha Example", "informant_name", "Meera Sample"),
        ("change Asha Example to Meera Sample", "informant_name", "Meera Sample"),
        ("मेरा सही नाम मीरा नमूना है", "informant_name", "मीरा नमूना"),
        ("माझे नाव मीरा नमुना आहे", "informant_name", "मीरा नमुना"),
        ("My address is 4 New Lane, Nashik 422001 and the time was 5 pm", "informant_address", "4 New Lane, Nashik 422001"),
        ("phone number is 91234 56789", "informant_phone", "91234 56789"),
    ]:
        def reply(text):
            import json
            import re
            codes = [c for c in re.findall(r"PRIVATE_[A-Z]+_\d+", text)]
            new = [c for c in codes if c != {"informant_name": "PRIVATE_NAME_1", "informant_address": "PRIVATE_ADDRESS_1",
                                             "informant_phone": "PRIVATE_PHONE_1"}[field]]
            return json.dumps({field: new[0]})
        _use(monkeypatch, reply)
        out = asyncio.run(F.extract_correction_llm(said, "k", SLOTS))
        assert value not in FakeChat.sent[0], said
        assert out == {field: value}, said


def test_ordinary_words_and_dates_are_left_alone():
    p = PrivateDetails("राम", None, None)
    for text in ("2026-12-28 19:00", "28-12-2026 1900", "₹20,000 and ₹1,50,000", "BNS 303(2)", "रामू आया", "PIN 411001"):
        assert p.scrub(text) == text
    assert unknown_code("PRIVATE_NAME_3") and not unknown_code("a private road")
