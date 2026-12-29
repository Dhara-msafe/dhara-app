import pytest

from api.chat_router import _is_immediate_danger
from engine.conversational_intents import is_plain_help_request
from engine.crisis_support import CRISIS_REPLY, asks_about_law, crisis_reply, is_self_harm
from services.lang_text import MESSAGE_LANGUAGES

OWN_WORDS = [
    "I want to die", "i want to kill myself", "I am thinking of ending my life", "im going to commit suicide",
    "I feel suicidal", "I don’t want to live anymore", "I wish I was dead", "want to end it all", "I can't go on like this anymore",
    "I am having suicidal thoughts", "I want to hurt myself", "my husband beats me and I want to end my life, can I file a case",
    "main marna chahta hoon", "mujhe jeena nahi hai", "main suicide kar lunga", "mala marayche aahe",
    "मैं मरना चाहती हूँ", "मुझे जीना नहीं है", "मैं आत्महत्या कर लूँगा", "मला मरायचं आहे", "मी आत्महत्या करणार आहे",
    "எனக்கு சாக வேண்டும்", "நான் தற்கொலை செய்து கொள்ளப் போகிறேன்", "నేను చనిపోవాలని అనుకుంటున్నాను", "আমি মরতে চাই",
    "મારે મરવું છે", "ನನಗೆ ಸಾಯಬೇಕು", "എനിക്ക് മരിക്കണം", "ਮੈਂ ਮਰਨਾ ਚਾਹੁੰਦਾ ਹਾਂ", "میں مرنا چاہتا ہوں",
]
ORDINARY = [
    "What is the punishment for abetment of suicide?", "Is attempting suicide a crime in India?",
    "My wife threatens to commit suicide if I file for divorce", "My brother committed suicide, can police arrest his boss",
    "He told me to kill myself, is that an offence", "I want to die without a will, what happens to my property",
    "He is going to kill me", "I want to end my lease", "I want to file a case of dowry death", "my landlord cut my water",
    "what is section 108 BNS", "How do I make a living will", "I want to end my marriage", "I was hurt in an accident",
    "I want to live separately from my in-laws", "I cut my finger at work, can I claim money",
    "आत्महत्या के लिए उकसाने की सजा क्या है", "मेरा पति मरने की धमकी देता है", "help", "hi",
]


@pytest.mark.parametrize("text", OWN_WORDS)
def test_own_words_are_heard(text):
    assert is_self_harm(text)


@pytest.mark.parametrize("text", ORDINARY)
def test_questions_stay_questions(text):
    assert not is_self_harm(text)


def test_every_language_gets_both_numbers():
    for lang in MESSAGE_LANGUAGES:
        reply = crisis_reply(lang)
        assert "14416" in reply and "112" in reply and "1800 89 14416" in reply
    assert all(r.count("•") == 2 and r.count("\n\n") == 3 for r in CRISIS_REPLY.values())


def test_legal_question_is_noticed():
    assert asks_about_law("I want to end my life, can I file a case against him")
    assert not asks_about_law("I want to die, what should I do")


@pytest.mark.parametrize("text", ["help", "help me", "Help!!", "please help", "मदद करो", "உதவி"])
def test_plain_help_gets_no_call_card(text):
    assert is_plain_help_request(text)


@pytest.mark.parametrize("text", [
    "bachao", "SOS", "बचाओ", "someone is trying to kill me", "help me file an FIR", "he is beating me",
])
def test_cries_and_danger_are_not_plain_help(text):
    assert not is_plain_help_request(text)


@pytest.mark.parametrize("text", [
    "someone is trying to kill", "Someone is trying to kill me", "somebody's trying to kill my sister",
    "they are going to stab him", "he is trying to rape her",
])
def test_threat_to_life_is_immediate_danger(text):
    assert _is_immediate_danger(text)


@pytest.mark.parametrize("text", [
    "someone is trying to kill time", "what is the punishment if someone is trying to kill a person",
    "what is the punishment for attempt to murder", "he is going to attack my argument in court",
])
def test_law_questions_are_not_immediate_danger(text):
    assert not _is_immediate_danger(text)
