"""
DHARA FIR Interview Engine — v3.2 (GPS + Evidence + Quality Fixes)
Conversational, stage-based FIR drafting assistant.
Fresh session isolation: every session is 100% blank — no carryover.

v3.1 fixes (2026-09):
  1. Date contradiction detection: "today" vs explicit extracted date.
  2. Place validation: off-topic answers go to parked_questions, re-ask place.
  3. parked_questions: new field, populated on off-topic probe answers.
  4. Accused slot guard: witness-about-accused answers rerouted to witnesses.
  5. Witness follow-up: vague witness answers trigger name/detail probe.
  6. Phone validation: placeholder / non-numeric phone → one retry.
  7. Section mapping fix: BNS 77/78 removed from general harassment.
  8. Incident type fallback: keyword classifier when LLM returns only ["other"].

v3.2 fixes (2026-09):
  5b. Vague witness detection: now catches answers with no names/numbers regardless of length.
  9.  Citation Guard: dropped_sections written to DB with reason_dropped field.
      suggest_sections() now returns (confirmed, dropped) tuple.
"""
from __future__ import annotations

import uuid
import json
import re
import asyncio
from datetime import datetime, timezone, date, timedelta
from typing import Optional
import httpx
import logging

from fir_texts import (
    DETAILS, FALLBACK_LETTER, HELPLINES, REPLIES, detail_value, label, reply_to_english, tr_reply, type_name,
)
from services.lang_text import say
from services.llm_client import LlmChat, UserMessage, light_model, main_model
from services.private_details import AI_NOTE, PrivateDetails, unknown_code

logger = logging.getLogger("fir_engine")

# ─── v3.3: Multilingual translation system ────────────────────────────────────
# All static bot messages, translated into hi / mr / ta (falls back to 'en').

_STATIC_TRANS: dict[str, dict[str, str]] = {
    "safe_prompt": {
        "en": "Before we begin: are you safe right now?",
        "hi": "शुरू करने से पहले: क्या आप अभी सुरक्षित हैं?",
        "mr": "सुरू करण्यापूर्वी: तुम्ही आत्ता सुरक्षित आहात का?",
        "ta": "தொடங்குவதற்கு முன்: நீங்கள் இப்போது பாதுகாப்பாக இருக்கிறீர்களா?",
        "te": "ప్రారంభించే ముందు: మీరు ఇప్పుడు సురక్షితంగా ఉన్నారా?",
        "kn": "ಪ್ರಾರಂಭಿಸುವ ಮೊದಲು: ನೀವು ಈಗ ಸುರಕ್ಷಿತವಾಗಿದ್ದೀರಾ?",
    },
    "safe_yes": {
        "en": "Yes, I'm safe",
        "hi": "हाँ, मैं सुरक्षित हूँ",
        "mr": "होय, मी सुरक्षित आहे",
        "ta": "ஆம், நான் பாதுகாப்பாக இருக்கிறேன்",
        "te": "అవును, నేను సురక్షితంగా ఉన్నాను",
        "kn": "ಹೌದು, ನಾನು ಸುರಕ್ಷಿತ",
    },
    "safe_no": {
        "en": "No, I need help",
        "hi": "नहीं, मुझे मदद चाहिए",
        "mr": "नाही, मला मदत हवी आहे",
        "ta": "இல்லை, எனக்கு உதவி வேண்டும்",
        "te": "లేదు, నాకు సహాయం కావాలి",
        "kn": "ಇಲ್ಲ, ನನಗೆ ಸಹಾಯ ಬೇಕು",
    },
    "not_safe_msg": {
        "en": (
            "\u26a0\ufe0f Please stay safe first.\n\n"
            "\U0001f4de Emergency: 112\n\U0001f4de Women Helpline: 181\n"
            "\U0001f4de Ambulance: 108\n\U0001f4de NALSA Legal Aid: 15100 (free)\n\n"
            "Call for help now if you are in immediate danger.\n\n"
            "When you are safe, tap the button below to continue filing your complaint."
        ),
        "hi": (
            "\u26a0\ufe0f पहले सुरक्षित रहें।\n\n"
            "\U0001f4de आपातकाल: 112\n\U0001f4de महिला हेल्पलाइन: 181\n"
            "\U0001f4de एम्बुलेंस: 108\n\U0001f4de NALSA निःशुल्क सहायता: 15100\n\n"
            "यदि आप तत्काल खतरे में हैं तो अभी मदद के लिए कॉल करें।\n\n"
            "जब सुरक्षित हों, शिकायत जारी रखने के लिए नीचे बटन दबाएं।"
        ),
        "mr": (
            "\u26a0\ufe0f प्रथम सुरक्षित राहा.\n\n"
            "\U0001f4de आणीबाणी: 112\n\U0001f4de महिला हेल्पलाइन: 181\n"
            "\U0001f4de रुग्णवाहिका: 108\n\U0001f4de NALSA मोफत मदत: 15100\n\n"
            "तात्काळ धोक्यात असल्यास आत्ता मदतीसाठी कॉल करा.\n\n"
            "सुरक्षित असाल तेव्हा, तक्रार सुरू ठेवण्यासाठी खाली बटण दाबा."
        ),
        "ta": (
            "\u26a0\ufe0f முதலில் பாதுகாப்பாக இருங்கள்.\n\n"
            "\U0001f4de அவசரநிலை: 112\n\U0001f4de மகளிர் உதவி: 181\n"
            "\U0001f4de ஆம்புலன்ஸ்: 108\n\U0001f4de NALSA இலவச உதவி: 15100\n\n"
            "ஆபத்தில் இருந்தால் உடனே அழையுங்கள்.\n\n"
            "பாதுகாப்பாக இருக்கும்போது, புகாரை தொடர கீழே உள்ள பொத்தானை அழுத்தவும்."
        ),
    },
    "safe_continue": {
        "en": "I'm safe now \u2014 continue filing",
        "hi": "मैं अब सुरक्षित हूँ — शिकायत जारी रखें",
        "mr": "मी आता सुरक्षित आहे — तक्रार सुरू ठेवा",
        "ta": "நான் இப்போது பாதுகாப்பாக இருக்கிறேன் — தொடரவும்",
    },
    "exit_now": {
        "en": "Exit for now",
        "hi": "अभी बाहर जाएं",
        "mr": "आत्ता बाहेर पडा",
        "ta": "இப்போது வெளியேறு",
    },
    "trust_msg": {
        "en": "Thank you for trusting DHARA with your complaint.",
        "hi": "DHARA पर विश्वास करने के लिए धन्यवाद।",
        "mr": "DHARA वर विश्वास ठेवल्याबद्दल धन्यवाद.",
        "ta": "DHARA யை நம்பி புகார் தெரிவித்தமைக்கு நன்றி.",
    },
    "pocso_alert": {
        "en": "\n\U0001f198 This may involve a child — Childline: 1098 (24\u00d77 FREE)",
        "hi": "\n\U0001f198 इसमें एक बच्चे का मामला हो सकता है — Childline: 1098 (24×7 निःशुल्क)",
        "mr": "\n\U0001f198 यात मुलाचा संबंध असू शकतो — Childline: 1098 (24×7 मोफत)",
        "ta": "\n\U0001f198 இதில் குழந்தை சம்பந்தப்பட்டிருக்கலாம் — Childline: 1098 (24×7 இலவசம்)",
    },
    "dv_alert": {
        "en": "\n\U0001f198 Women / DV Helpline: 181 (24\u00d77 FREE)",
        "hi": "\n\U0001f198 महिला / घरेलू हिंसा हेल्पलाइन: 181 (24×7 निःशुल्क)",
        "mr": "\n\U0001f198 महिला / घरगुती हिंसाचार हेल्पलाइन: 181 (24×7 मोफत)",
        "ta": "\n\U0001f198 மகளிர் / குடும்ப வன்முறை உதவி: 181 (24×7 இலவசம்)",
    },
    "what_happened": {
        "en": "\nPlease tell me in your own words: what happened?\nTake your time — speak or type freely.",
        "hi": "\nकृपया अपने शब्दों में बताएं: क्या हुआ?\nजल्दी मत करें — बोलकर या टाइप करके बताएं।",
        "mr": "\nकृपया तुमच्या शब्दांत सांगा: काय झाले?\nघाई करू नका — बोलून किंवा टाइप करून सांगा.",
        "ta": "\nதயவுசெய்து உங்கள் வார்த்தைகளில் சொல்லுங்கள்: என்ன நடந்தது?\nதாராளமாக பேசுங்கள் அல்லது டைப் செய்யுங்கள்.",
    },
    "safe_now_continue": {
        "en": "I'm glad you're safe. Please tell me in your own words: what happened?\nTake your time — speak or type freely.",
        "hi": "खुशी है कि आप सुरक्षित हैं। कृपया बताएं: क्या हुआ?\nजल्दी मत करें — बोलकर या टाइप करके बताएं।",
        "mr": "तुम्ही सुरक्षित आहात हे ऐकून बरे वाटले. कृपया सांगा: काय झाले?\nघाई करू नका — बोलून किंवा टाइप करून सांगा.",
        "ta": "நீங்கள் பாதுகாப்பாக இருக்கிறீர்கள் என்று மகிழ்ச்சி. என்ன நடந்தது?\nதாராளமாக பேசுங்கள் அல்லது டைப் செய்யுங்கள்.",
    },
    "more_detail": {
        "en": "Could you share a bit more detail about what happened?",
        "hi": "क्या आप जो हुआ उसके बारे में थोड़ा और विस्तार से बता सकते हैं?",
        "mr": "जे झाले त्याबद्दल थोडे अधिक सांगू शकता का?",
        "ta": "என்ன நடந்தது என்பதை இன்னும் கொஞ்சம் விவரமாக சொல்ல முடியுமா?",
    },
    "emergency_danger": {
        "en": (
            "\u26a0\ufe0f You seem to be describing an ongoing emergency.\n\n"
            "Please call for help FIRST:\n"
            "\U0001f4de Emergency: 112\n\U0001f4de Women Helpline: 181\n\U0001f4de Ambulance: 108\n\n"
            "Your session is saved. Come back to complete your complaint when you are safe."
        ),
        "hi": (
            "\u26a0\ufe0f ऐसा लगता है कि आप एक चल रही आपातस्थिति बता रहे हैं।\n\n"
            "पहले मदद के लिए कॉल करें:\n"
            "\U0001f4de आपातकाल: 112\n\U0001f4de महिला हेल्पलाइन: 181\n\U0001f4de एम्बुलेंस: 108\n\n"
            "आपका सत्र सुरक्षित है। सुरक्षित होने पर वापस आएं।"
        ),
        "mr": (
            "\u26a0\ufe0f असे वाटते की तुम्ही सध्या आणीबाणीची परिस्थिती सांगत आहात.\n\n"
            "आधी मदतीसाठी कॉल करा:\n"
            "\U0001f4de आणीबाणी: 112\n\U0001f4de महिला हेल्पलाइन: 181\n\U0001f4de रुग्णवाहिका: 108\n\n"
            "तुमचे सत्र जतन आहे. सुरक्षित असाल तेव्हा परत या."
        ),
        "ta": (
            "\u26a0\ufe0f நீங்கள் தொடர்ந்து நடக்கும் அவசரநிலையை விவரிப்பது போல் தெரிகிறது.\n\n"
            "முதலில் உதவிக்கு அழையுங்கள்:\n"
            "\U0001f4de அவசரநிலை: 112\n\U0001f4de மகளிர் உதவி: 181\n\U0001f4de ஆம்புலன்ஸ்: 108\n\n"
            "உங்கள் session சேமிக்கப்பட்டுள்ளது. பாதுகாப்பாக இருக்கும்போது திரும்பி வாருங்கள்."
        ),
    },
    "safe_continue_short": {
        "en": "I'm safe \u2014 continue filing",
        "hi": "मैं सुरक्षित हूँ — शिकायत जारी रखें",
        "mr": "मी सुरक्षित आहे — तक्रार सुरू ठेवा",
        "ta": "நான் பாதுகாப்பாக இருக்கிறேன் — தொடரவும்",
    },
    "thanks_sharing": {
        "en": "Thank you for telling me. I've noted this as {types_str}.\n\nJust a few questions to complete your complaint.\n\n{suffix}",
        "hi": "साझा करने के लिए धन्यवाद। मैं देख सकता हूँ कि यह {types_str} से संबंधित है।\n\nआपकी शिकायत पूरी करने के लिए कुछ सवाल हैं।\n\n{suffix}",
        "mr": "सांगितल्याबद्दल धन्यवाद. हे {types_str} शी संबंधित आहे.\n\nतक्रार पूर्ण करण्यासाठी काही प्रश्न आहेत.\n\n{suffix}",
        "ta": "பகிர்ந்துகொண்டதற்கு நன்றி. இது {types_str} தொடர்பானது.\n\nபுகாரை முழுமையாக்க சில கேள்விகள் கேட்கிறேன்.\n\n{suffix}",
    },
    "hello": {
        "en": "Hello! I'm DHARA, your legal assistant.\nI'll help you write your police complaint, one step at a time.",
        "hi": "नमस्ते! मैं DHARA हूँ, आपकी कानूनी सहायक।\nमैं पुलिस शिकायत लिखने में एक-एक कदम पर आपकी मदद करूँगी।",
        "mr": "नमस्कार! मी DHARA, तुमची कायदेशीर सहाय्यक.\nपोलीस तक्रार लिहिण्यात मी एक-एक पाऊल तुमची मदत करेन.",
        "ta": "வணக்கம்! நான் DHARA, உங்கள் சட்ட உதவியாளர்.\nகாவல்துறை புகாரை எழுத படிப்படியாக உதவுகிறேன்.",
    },
    "bad_time": {
        "en": "That time doesn't look valid. Please type it like 2:30 PM.",
        "hi": "यह समय सही नहीं लग रहा। कृपया ऐसे लिखें: 2:30 PM।",
        "mr": "ही वेळ बरोबर वाटत नाही. कृपया असे लिहा: 2:30 PM.",
        "ta": "இந்த நேரம் சரியாக இல்லை. இப்படி எழுதுங்கள்: 2:30 PM.",
    },
    "updated": {
        "en": "Done, I've updated that.",
        "hi": "हो गया, मैंने बदल दिया है।",
        "mr": "झाले, मी बदल केला आहे.",
        "ta": "மாற்றிவிட்டேன்.",
    },
    "not_updated": {
        "en": "I couldn't tell what to change. Please say it like: \"change my name to Asha\".",
        "hi": "समझ नहीं आया कि क्या बदलना है। ऐसे लिखें: \"मेरा नाम आशा कर दें\"।",
        "mr": "काय बदलायचे ते समजले नाही. असे लिहा: \"माझे नाव आशा करा\".",
        "ta": "எதை மாற்ற வேண்டும் என்று புரியவில்லை. இப்படி எழுதுங்கள்: \"என் பெயரை ஆஷா என மாற்றவும்\".",
    },
    # Used when the story fits none of the listed types ("other").
    "thanks_plain": {
        "en": "Thank you for telling me. Just a few questions to complete your complaint.\n\n{suffix}",
        "hi": "बताने के लिए धन्यवाद। शिकायत पूरी करने के लिए बस कुछ सवाल हैं।\n\n{suffix}",
        "mr": "सांगितल्याबद्दल धन्यवाद. तक्रार पूर्ण करण्यासाठी फक्त काही प्रश्न आहेत.\n\n{suffix}",
        "ta": "சொன்னதற்கு நன்றி. புகாரை முடிக்க சில கேள்விகள் மட்டும்.\n\n{suffix}",
    },
    "welcome_back": {
        "en": "Welcome back! Continuing from where you left off.\n\n{suffix}",
        "hi": "वापस स्वागत है! जहाँ छोड़ा था वहाँ से जारी रखते हैं।\n\n{suffix}",
        "mr": "परत स्वागत आहे! जिथे सोडले होते तिथून सुरू ठेवूया.\n\n{suffix}",
        "ta": "மீண்டும் வரவேற்கிறோம்! நீங்கள் நிறுத்திய இடத்தில் இருந்து தொடரலாம்.\n\n{suffix}",
    },
    "gps_found": {
        "en": "I found this address:\n\n\U0001f4cd {addr}\n\nIs this correct?",
        "hi": "मुझे यह पता मिला:\n\n\U0001f4cd {addr}\n\nक्या यह सही है?",
        "mr": "मला हा पत्ता सापडला:\n\n\U0001f4cd {addr}\n\nहे बरोबर आहे का?",
        "ta": "இந்த முகவரி கிடைத்தது:\n\n\U0001f4cd {addr}\n\nசரிதானா?",
    },
    "gps_yes": {
        "en": "Yes, that's correct",
        "hi": "हाँ, यह सही है",
        "mr": "होय, हे बरोबर आहे",
        "ta": "ஆம், சரிதான்",
    },
    "gps_no": {
        "en": "No, use text description",
        "hi": "नहीं, टेक्स्ट विवरण का उपयोग करें",
        "mr": "नाही, मजकूर वर्णन वापरा",
        "ta": "இல்லை, உரை விவரத்தை பயன்படுத்துக",
    },
    "gps_text_noted": {
        "en": "Got it, I've noted that as your location detail: “{text}”",
        "hi": "ठीक है, मैंने इसे आपकी जगह के विवरण के रूप में नोट कर लिया है: “{text}”",
        "mr": "ठीक आहे, मी हे तुमचे ठिकाणाचे तपशील म्हणून नोंदवले आहे: “{text}”",
        "ta": "சரி, இதை உங்கள் இட விவரமாக குறித்துக்கொண்டேன்: “{text}”",
    },
    "gps_not_captured": {
        "en": "Just so you know — no GPS coordinates were captured (this screen couldn't read your location), so I haven't recorded a place yet.",
        "hi": "ध्यान दें — GPS निर्देशांक नहीं मिल पाए (यह स्क्रीन आपकी लोकेशन नहीं पढ़ सकी), इसलिए अभी तक कोई जगह दर्ज नहीं हुई है।",
        "mr": "लक्षात घ्या — GPS निर्देशांक मिळाले नाहीत (ही स्क्रीन तुमचे स्थान वाचू शकली नाही), त्यामुळे अजून कोणतेही ठिकाण नोंदवलेले नाही.",
        "ta": "கவனிக்கவும் — GPS ஆயத்தொலைவுகள் பெறப்படவில்லை (இந்தத் திரை உங்கள் இருப்பிடத்தைப் படிக்க முடியவில்லை), எனவே இன்னும் இடம் பதிவு செய்யப்படவில்லை.",
    },
    "place_off_topic": {
        "en": "I've noted your question and will come back to it.\n\nFor the complaint, I need the **location** of the incident.\n{suffix}",
        "hi": "मैंने आपका सवाल नोट कर लिया है और बाद में उस पर वापस आऊंगा।\n\nशिकायत के लिए, मुझे घटना की **जगह** चाहिए।\n{suffix}",
        "mr": "मी तुमचा प्रश्न नोंदला आहे आणि नंतर त्याकडे परत येईन.\n\nतक्रारीसाठी, मला घटनेचे **ठिकाण** हवे आहे.\n{suffix}",
        "ta": "உங்கள் கேள்வியை குறித்துக்கொண்டேன், பின்னர் திரும்பி வருவேன்.\n\nபுகாருக்காக, சம்பவம் நடந்த **இடம்** தேவை.\n{suffix}",
    },
    "section_found": {
        "en": (
            "Based on your description, the following BNS sections appear to apply:\n\n{sec_lines}\n\n"
            "\u26a0\ufe0f These are suggestions only \u2014 the investigating officer determines final sections.\n\n"
            "Shall I proceed with generating your draft?"
        ),
        "hi": (
            "आपके विवरण के आधार पर, निम्नलिखित BNS धाराएं लागू होती हैं:\n\n{sec_lines}\n\n"
            "\u26a0\ufe0f ये केवल सुझाव हैं — जांच अधिकारी अंतिम धाराएं तय करेंगे।\n\n"
            "क्या मैं आपका मसौदा तैयार करूँ?"
        ),
        "mr": (
            "तुमच्या वर्णनावर आधारित, खालील BNS कलम लागू होतात:\n\n{sec_lines}\n\n"
            "\u26a0\ufe0f हे केवळ सुचवणे आहेत — तपास अधिकारी अंतिम कलम ठरवतात.\n\n"
            "मसुदा तयार करू का?"
        ),
        "ta": (
            "உங்கள் விவரணையின் அடிப்படையில், பின்வரும் BNS பிரிவுகள் பொருந்தும்:\n\n{sec_lines}\n\n"
            "\u26a0\ufe0f இவை பரிந்துரைகள் மட்டுமே — விசாரணை அதிகாரி இறுதி பிரிவுகளை தீர்மானிப்பார்.\n\n"
            "டிராஃப்ட்டை உருவாக்கட்டுமா?"
        ),
    },
    "section_none": {
        "en": (
            "I've gathered all the details for your complaint.\n\n"
            "The applicable BNS sections will be noted by the investigating officer.\n\n"
            "Ready to generate your FIR draft?"
        ),
        "hi": (
            "मैंने आपकी शिकायत के लिए सभी विवरण एकत्र कर लिए हैं।\n\n"
            "लागू BNS धाराएं जांच अधिकारी द्वारा नोट की जाएंगी।\n\n"
            "क्या आप FIR मसौदा तैयार करने के लिए तैयार हैं?"
        ),
        "mr": (
            "मी तुमच्या तक्रारीसाठी सर्व तपशील गोळा केले आहेत.\n\n"
            "लागू BNS कलम तपास अधिकाऱ्याकडून नोंदवले जातील.\n\n"
            "FIR मसुदा तयार करायचा आहे का?"
        ),
        "ta": (
            "உங்கள் புகாருக்கான அனைத்து விவரங்களையும் சேகரித்தேன்.\n\n"
            "பொருந்தும் BNS பிரிவுகளை விசாரணை அதிகாரி குறிப்பிடுவார்.\n\n"
            "FIR டிராஃப்ட்டை உருவாக்க தயாரா?"
        ),
    },
    "yes_proceed": {
        "en": "Yes, proceed",
        "hi": "हाँ, आगे बढ़ें",
        "mr": "होय, पुढे जा",
        "ta": "ஆம், தொடரவும்",
    },
    "go_back": {
        "en": "Go back",
        "hi": "वापस जाएं",
        "mr": "मागे जा",
        "ta": "திரும்பு",
    },
    "summary_correct": {
        "en": "Please check your complaint:\n\n{summary}\n\nIs everything correct? Shall I write your FIR draft?",
        "hi": "कृपया अपनी शिकायत जाँच लें:\n\n{summary}\n\nक्या सब कुछ सही है? क्या मैं FIR मसौदा तैयार करूँ?",
        "mr": "कृपया तुमची तक्रार तपासा:\n\n{summary}\n\nसर्व काही बरोबर आहे का? FIR मसुदा तयार करू का?",
        "ta": "உங்கள் புகாரைச் சரிபார்க்கவும்:\n\n{summary}\n\nஎல்லாம் சரியா? FIR டிராஃப்ட்டை உருவாக்கட்டுமா?",
    },
    "yes_generate": {
        "en": "Yes, generate my draft",
        "hi": "हाँ, मसौदा तैयार करें",
        "mr": "होय, मसुदा तयार करा",
        "ta": "ஆம், டிராஃப்ட்டை உருவாக்குக",
    },
    "edit_something": {
        "en": "Edit something",
        "hi": "कुछ बदलें",
        "mr": "काहीतरी बदला",
        "ta": "ஏதாவது திருத்துக",
    },
    "what_to_change": {
        "en": "What would you like to change? Please type the correction and I'll update your complaint.",
        "hi": "आप क्या बदलना चाहते हैं? कृपया सुधार टाइप करें और मैं आपकी शिकायत अपडेट करूंगा।",
        "mr": "तुम्हाला काय बदलायचे आहे? कृपया दुरुस्ती टाइप करा आणि मी तुमची तक्रार अपडेट करेन.",
        "ta": "என்ன மாற்ற விரும்புகிறீர்கள்? திருத்தத்தை டைப் செய்யுங்கள்.",
    },
    "draft_ready": {
        "en": "\u2705 Your FIR draft is ready!\n\nTap \"View Draft\" to see, save, or export it.",
        "hi": "\u2705 आपका FIR मसौदा तैयार है!\n\n\"ड्राफ्ट देखें\" दबाकर देखें, सहेजें या निर्यात करें।",
        "mr": "\u2705 तुमचा FIR मसुदा तयार आहे!\n\n\"View Draft\" दाबून पहा, जतन करा किंवा निर्यात करा.",
        "ta": "\u2705 உங்கள் FIR டிராஃப்ட் தயார்!\n\n\"டிராஃப்ட்டைப் பார்க்க\" தட்டிப் பாருங்கள், சேமியுங்கள் அல்லது பகிருங்கள்.",
    },
    "draft_already": {
        "en": "Your draft is ready. Tap \"View Draft\" to see it.",
        "hi": "आपका मसौदा तैयार है। \"ड्राफ्ट देखें\" दबाकर देखें।",
        "mr": "तुमचा मसुदा तयार आहे. \"View Draft\" दाबून पहा.",
        "ta": "உங்கள் டிராஃப்ட் தயார். \"டிராஃப்ட்டைப் பார்க்க\" தட்டிப் பாருங்கள்.",
    },
    "cybercrime_alert": {
        "en": (
            "\U0001f6a8 IMPORTANT \u2014 CYBERCRIME GOLDEN HOUR ALERT:\n"
            "Call 1930 (National Cybercrime Helpline) IMMEDIATELY if you lost money.\n"
            "Report as early as you can. It is not certain that the money will come back.\n"
            "You can also file at cybercrime.gov.in\n\n"
        ),
        "hi": (
            "\U0001f6a8 महत्वपूर्ण \u2014 साइबर अपराध स्वर्णिम घंटा:\n"
            "पैसे खोए हैं तो तुरंत 1930 (राष्ट्रीय साइबर अपराध हेल्पलाइन) पर कॉल करें।\n"
            "जितनी जल्दी हो सके रिपोर्ट करें। पैसा वापस मिलना पक्का नहीं है।\n"
            "cybercrime.gov.in पर भी दर्ज करें।\n\n"
        ),
        "mr": (
            "\U0001f6a8 महत्वाचे \u2014 सायबर गुन्हा गोल्डन अवर:\n"
            "पैसे गेले असतील तर 1930 (राष्ट्रीय सायबर गुन्हा हेल्पलाइन) वर ताबडतोब कॉल करा.\n"
            "cybercrime.gov.in वरही नोंदवा.\n\n"
        ),
        "ta": (
            "\U0001f6a8 முக்கியம் \u2014 சைபர் கிரைம் தங்கநேரம்:\n"
            "பணம் இழந்திருந்தால் 1930 (தேசிய சைபர் கிரைம் உதவி) உடனே அழையுங்கள்.\n"
            "cybercrime.gov.in இலும் பதிவு செய்யலாம்.\n\n"
        ),
    },
}

# Probe question translations (hi / mr / ta only; falls back to English PROBE_Q["message"])
_PROBE_MSG_TRANS: dict[str, dict[str, str]] = {
    "probe_date": {
        "hi": 'यह कब हुआ?\nतारीख और लगभग समय बताएं, जैसे "कल शाम 7 बजे"।',
        "mr": 'हे केव्हा झाले?\nतारीख आणि अंदाजे वेळ सांगा, जसे "काल संध्याकाळी 7 वाजता".',
        "ta": 'இது எப்போது நடந்தது?\nதேதியும் தோராயமான நேரமும் சொல்லுங்கள், உதாரணம் "நேற்று மாலை 7 மணி".',
    },
    "probe_time": {
        "hi": "यह लगभग किस समय हुआ?",
        "mr": "हे अंदाजे किती वाजता झाले?",
        "ta": "இது தோராயமாக எத்தனை மணிக்கு நடந்தது?",
    },
    "probe_place_text": {
        "hi": 'यह कहाँ हुआ?\nइलाका और शहर बताएं, और कोई पहचान जैसे लैंडमार्क या बस नंबर।',
        "mr": 'हे कुठे झाले?\nपरिसर आणि शहर सांगा, आणि एखादी खूण जसे लँडमार्क किंवा बस क्रमांक.',
        "ta": 'இது எங்கே நடந்தது?\nபகுதி, நகரம், மற்றும் அடையாளம் (அருகிலுள்ள இடம் அல்லது பேருந்து எண்) சொல்லுங்கள்.',
    },
    "probe_place_gps": {
        "hi": "क्या आप GPS से सटीक घटना स्थान बताना चाहेंगे?\n(पुलिस को सटीक स्थान पहचानने में मदद करता है — वैकल्पिक)",
        "mr": "तुम्हाला GPS वापरून अचूक घटनेचे ठिकाण दाखवायचे आहे का?\n(पोलिसांना अचूक जागा ओळखण्यास मदत — पर्यायी)",
        "ta": "GPS மூலம் துல்லியமான சம்பவ இடத்தை குறிக்க விரும்புகிறீர்களா?\n(விருப்பத்தேர்வு)",
    },
    "probe_theft_items": {
        "hi": 'क्या चोरी हुआ और उसकी लगभग कीमत क्या थी?\nजैसे: फ़ोन ₹20,000, पर्स में ₹3,000।',
        "mr": 'काय चोरीला गेले आणि त्याची अंदाजे किंमत किती?\nउदा: फोन ₹20,000, पाकिटात ₹3,000.',
        "ta": 'என்ன திருடப்பட்டது, அதன் மதிப்பு தோராயமாக எவ்வளவு?\nஉதாரணம்: தொலைபேசி ₹20,000, பர்ஸில் ₹3,000.',
    },
    "probe_injury": {
        "hi": 'क्या किसी को चोट लगी?',
        "mr": 'कोणाला दुखापत झाली का?',
        "ta": 'யாருக்காவது காயம் ஏற்பட்டதா?',
    },
    "probe_assault_mlc": {
        "hi": "क्या आप अस्पताल या डॉक्टर के पास गए? क्या Medico-Legal Certificate (MLC) है?",
        "mr": "तुम्ही रुग्णालय किंवा डॉक्टरकडे गेलात का? MLC आहे का?",
        "ta": "மருத்துவமனை சென்றீர்களா? MLC உள்ளதா?",
    },
    "probe_cyber_amount": {
        "hi": 'कितना पैसा गया, और किस बैंक खाते या UPI ID से गया?\nजैसे: UPI से ₹20,000, मेरे SBI खाते से जिसके आखिरी अंक 1234 हैं। आखिरी 4 अंक काफ़ी हैं।',
        "mr": 'किती पैसे गेले, आणि कोणत्या बँक खात्यातून किंवा UPI ID वरून गेले?\nउदा: UPI ने ₹20,000, माझ्या SBI खात्यातून, शेवटचे अंक 1234. शेवटचे 4 अंक पुरेसे आहेत.',
        "ta": 'எவ்வளவு பணம் இழந்தீர்கள், எந்த வங்கிக் கணக்கு அல்லது UPI ID-யிலிருந்து சென்றது?\nஉதாரணம்: UPI மூலம் ₹20,000, 1234 என முடியும் என் SBI கணக்கிலிருந்து. கடைசி 4 இலக்கங்கள் போதும்.',
    },
    "probe_harassment_online": {
        "hi": "क्या यह उत्पीड़न ऑनलाइन हुआ, व्यक्तिगत रूप से, या दोनों?",
        "mr": "हा छळ ऑनलाइन झाला, प्रत्यक्ष, की दोन्ही?",
        "ta": "இந்த தொல்லை ஆன்லைனில் நடந்ததா, நேரடியாகவா, இல்லை இரண்டுமா?",
    },
    "probe_accused": {
        "hi": 'क्या आप जानते हैं यह किसने किया?\nनाम, या वे कैसे दिखते थे।',
        "mr": 'हे कोणी केले माहीत आहे का?\nनाव, किंवा ते कसे दिसत होते.',
        "ta": 'இதைச் செய்தது யார் என்று தெரியுமா?\nபெயர், அல்லது அவர்களின் தோற்றம்.',
    },
    "probe_witnesses": {
        "hi": 'क्या किसी और ने यह देखा?\nअगर हाँ, तो उनके नाम या फ़ोन नंबर, अगर हों।',
        "mr": 'आणखी कोणी हे पाहिले का?\nहो असल्यास, त्यांची नावे किंवा फोन नंबर, असल्यास.',
        "ta": 'வேறு யாராவது பார்த்தார்களா?\nஆம் எனில், அவர்களின் பெயர் அல்லது தொலைபேசி எண், இருந்தால்.',
    },
    "probe_witnesses_detail": {
        "hi": "गवाह मौजूद थे — क्या आप उनके नाम या संपर्क नंबर बता सकते हैं?",
        "mr": "साक्षीदार उपस्थित होते — त्यांची नावे किंवा संपर्क क्रमांक सांगता येईल का?",
        "ta": "சாட்சிகள் இருந்தார்கள் — அவர்களின் பெயர்கள் அல்லது தொடர்பு எண்கள் சொல்ல முடியுமா?",
    },
    "probe_evidence": {
        "hi": "क्या संलग्न करने के लिए सबूत है? (फ़ोटो, वीडियो, स्क्रीनशॉट, रिपोर्ट — 10 फ़ाइलें तक)",
        "mr": "संलग्न करण्यासाठी काही पुरावे आहेत का? (फोटो, व्हिडिओ, अहवाल — 10 फाइल्सपर्यंत)",
        "ta": "இணைக்க சான்றுகள் உள்ளதா? (புகைப்படங்கள், வீடியோக்கள் — 10 ஃபைல்கள் வரை)",
    },
    "probe_informant_name": {
        "hi": "लगभग हो गया! FIR के लिए आपका पूरा नाम (जैसा शिकायत पर दिखेगा):",
        "mr": "जवळजवळ झाले! FIR साठी तुमचे पूर्ण नाव (तक्रारीवर जसे दिसेल):",
        "ta": "கிட்டத்தட்ட முடிந்தது! FIR க்கு உங்கள் முழு பெயர்:",
    },
    "probe_informant_address": {
        "hi": "आपका पूरा पता (घर/फ्लैट नंबर, सड़क, क्षेत्र, शहर, PIN कोड):",
        "mr": "तुमचा पूर्ण पत्ता (घर/फ्लॅट नंबर, रस्ता, परिसर, शहर, PIN कोड):",
        "ta": "உங்கள் முழு முகவரி (வீடு/அடுக்குமாடி எண், தெரு, நகரம், PIN குறியீடு):",
    },
    "probe_informant_phone": {
        "hi": "आपका मोबाइल नंबर (पुलिस इस पर संपर्क करेगी):",
        "mr": "तुमचा मोबाईल नंबर (पोलीस याद्वारे संपर्क साधतील):",
        "ta": "உங்கள் மொபைல் எண் (காவல்துறை தொடர்பு கொள்ள):",
    },
    "probe_informant_phone_retry": {
        "hi": "वह वैध मोबाइल नंबर नहीं लगता। कृपया 10 अंकों का भारतीय नंबर दर्ज करें:",
        "mr": "ते वैध मोबाईल नंबर नाही. 10 अंकी भारतीय मोबाईल नंबर टाका:",
        "ta": "சரியான மொபைல் எண் போல் தெரியவில்லை. 10 இலக்க இந்திய மொபைல் எண் உள்ளிடுங்கள்:",
    },
    "probe_force_used": {
        "hi": "क्या कोई बल, धमकी या हथियार का उपयोग हुआ?",
        "mr": "काही बळाचा वापर, धमकी किंवा शस्त्र वापरले का?",
        "ta": "வலிந்து கொடுமைப்படுத்தல், மிரட்டல் அல்லது ஆயுதம் பயன்பாடு இருந்ததா?",
    },
    "probe_stolen_phone_imei": {
        "hi": "क्या फोन चोरी हुआ? IMEI नंबर पता है? (*#06# डायल करें)",
        "mr": "फोन चोरी झाला का? IMEI नंबर माहीत आहे का? (*#06# डायल करा)",
        "ta": "ஃபோன் திருடப்பட்டதா? IMEI எண் தெரியுமா? (*#06# அழையுங்கள்)",
    },
    # B-75: used instead of probe_stolen_phone_imei when the citizen's
    # theft-items answer already named a phone -- doesn't re-ask "Was a
    # phone stolen?", just asks for the IMEI directly.
    "probe_stolen_phone_imei_confirmed": {
        "hi": 'क्या चोरी हुए फ़ोन का IMEI नंबर पता है? इससे पुलिस उसे ढूँढ सकती है।\nयह फ़ोन के डिब्बे या बिल पर लिखा होता है।',
        "mr": 'चोरीला गेलेल्या फोनचा IMEI नंबर माहीत आहे का? त्यामुळे पोलिसांना तो शोधता येतो.\nतो फोनच्या बॉक्सवर किंवा बिलावर असतो.',
        "ta": 'திருடப்பட்ட தொலைபேசியின் IMEI எண் தெரியுமா? அதைக் கண்டுபிடிக்க காவல்துறைக்கு உதவும்.\nஅது தொலைபேசியின் பெட்டி அல்லது ரசீதில் இருக்கும்.',
    },
    "probe_sim_blocked": {
        "hi": "क्या SIM ब्लॉक किया? (Airtel 121 / Jio 198 / BSNL 1500 पर कॉल करें)",
        "mr": "SIM ब्लॉक केले का? (Airtel 121 / Jio 198 / BSNL 1500 वर कॉल करा)",
        "ta": "SIM தடுத்தீர்களா? (Airtel 121 / Jio 198 / BSNL 1500)",
    },
    "probe_incident_place_detail": {
        "hi": "कोई अतिरिक्त स्थान विवरण? (बस नंबर, ट्रेन डिब्बा, वाहन पंजीकरण आदि)",
        "mr": "कोणतेही अतिरिक्त ठिकाण तपशील? (बस क्रमांक, ट्रेन डबा, वाहन नोंदणी)",
        "ta": "கூடுதல் இட விவரங்கள்? (பேருந்து எண், ரயில் பெட்டி, வாகன எண்)",
    },
    "probe_transaction_ids": {
        "hi": "Transaction ID(s) या UTR नंबर बताएं। (SMS, ईमेल या ऐप इतिहास में देखें)",
        "mr": "Transaction ID(s) किंवा UTR क्रमांक द्या. (SMS, ईमेल किंवा ऐप इतिहासात पहा)",
        "ta": "Transaction ID(s) அல்லது UTR எண்களைப் பகிர்ந்துகொள்ளுங்கள்.",
    },
    "probe_scammer_contact": {
        "hi": 'जिसने यह किया, उसके बारे में कुछ पता है?\nनाम, फ़ोन नंबर, UPI ID, खाता या वेबसाइट, जो भी हो।',
        "mr": 'ज्याने हे केले त्याबद्दल काही माहिती आहे का?\nनाव, फोन नंबर, UPI ID, खाते किंवा वेबसाइट, जे असेल ते.',
        "ta": 'இதைச் செய்தவர் பற்றி ஏதாவது தெரியுமா?\nபெயர், தொலைபேசி எண், UPI ID, கணக்கு அல்லது இணையதளம்.',
    },
    "probe_dv_duration": {
        "hi": "यह कब से हो रहा है? (उदा: 3 महीने, 2 साल)",
        "mr": "हे किती दिवसांपासून होत आहे? (उदा: 3 महिने, 2 वर्षे)",
        "ta": "இது எவ்வளவு காலமாக நடக்கிறது? (உதாரணம்: 3 மாதங்கள், 2 ஆண்டுகள்)",
    },
    "probe_dv_children": {
        "hi": "क्या घर में 18 वर्ष से कम आयु के प्रभावित बच्चे हैं?",
        "mr": "घरात 18 वर्षांपेक्षा कमी वयाची प्रभावित मुले आहेत का?",
        "ta": "வீட்டில் பாதிக்கப்பட்ட 18 வயதுக்குட்பட்ட குழந்தைகள் உள்ளார்களா?",
    },
    "probe_posh_employer": {
        "hi": "नियोक्ता/कंपनी का नाम और कार्यस्थल का पता?",
        "mr": "नियोक्त्याचे/कंपनीचे नाव आणि कार्यस्थळाचा पत्ता?",
        "ta": "நிறுவனத்தின் பெயர் மற்றும் பணியிட முகவரி?",
    },
    "probe_posh_role": {
        "hi": "आपकी भूमिका और उत्पीड़क की पदवी?",
        "mr": "तुमची भूमिका आणि छळ करणाऱ्याचे पद?",
        "ta": "உங்கள் பதவி மற்றும் தொல்லை செய்தவரின் பதவி?",
    },
    "probe_posh_icc": {
        "hi": "क्या ICC में पहले से रिपोर्ट किया गया है?",
        "mr": "ICC ला आधी तक्रार केली आहे का?",
        "ta": "ICC யிடம் ஏற்கனவே புகாரளித்தீர்களா?",
    },
    "probe_consumer_company": {
        "hi": 'कौन सी कंपनी या विक्रेता था?\nऑर्डर नंबर, फ़ोन नंबर या वेबसाइट हो तो वह भी बताएं।',
        "mr": 'कोणती कंपनी किंवा विक्रेता होता?\nऑर्डर नंबर, फोन नंबर किंवा वेबसाइट असल्यास तेही सांगा.',
        "ta": 'எந்த நிறுவனம் அல்லது விற்பனையாளர்?\nஆர்டர் எண், தொலைபேசி எண், இணையதளம் இருந்தால் சேர்க்கவும்.',
    },
    "probe_consumer_order_id": {
        "hi": "ऑर्डर ID, Transaction संदर्भ, या शिकायत नंबर?",
        "mr": "ऑर्डर ID, व्यवहार संदर्भ, किंवा तक्रार क्रमांक?",
        "ta": "ஆர்டர் ID, பரிவர்த்தனை எண், அல்லது புகார் எண் உள்ளதா?",
    },
}


def _tm(key: str, lang: str, **kwargs) -> str:
    """Return translated message for `key` in `lang`, falling back to English."""
    trans = _STATIC_TRANS.get(key, {})
    msg = trans.get(lang) or trans.get("en", f"[{key}]")
    if kwargs:
        try:
            msg = msg.format(**kwargs)
        except (KeyError, IndexError):
            pass
    return msg


def _tp(probe_key: str, lang: str) -> str:
    """Return translated probe question for `probe_key` in `lang`, falling back to PROBE_Q message."""
    trans = _PROBE_MSG_TRANS.get(probe_key, {})
    return trans.get(lang) or PROBE_Q.get(probe_key, {}).get("message", "")


# ─── Stage constants ───────────────────────────────────────────────────────────
STAGE_SAFETY_GATE     = "safety_gate"
STAGE_FREE_NARRATIVE  = "free_narrative"
STAGE_PROBE           = "probe"
STAGE_GPS_CONFIRM     = "gps_confirm"
STAGE_SECTION_SUGGEST = "section_suggest"
STAGE_READ_BACK       = "read_back"
STAGE_CORRECTION      = "correction"
STAGE_DRAFT           = "draft"
STAGE_COMPLETED       = "completed"

# ─── Input type hints (controls frontend rendering) ───────────────────────────
INPUT_TEXT        = "text"
INPUT_VOICE_TEXT  = "voice_or_text"
INPUT_QUICK_REPLY = "quick_reply"
INPUT_GPS         = "gps"
INPUT_EVIDENCE    = "evidence"
INPUT_CONFIRM     = "confirm"
INPUT_DONE        = "done"

# ─── Safety flag detection ────────────────────────────────────────────────────
_SAFETY_KW: dict[str, list[str]] = {
    "DV":     ["domestic violence", "husband beat", "dahej", "gharelu hinsa",
               "pati ne", "dowry", "marital violence", "wife beating"],
    "SEXUAL": ["rape", "sexual assault", "molest", "balaatkaar", "sexual harassment",
               "groped", "eve teas", "outrage modesty"],
    "POCSO":  ["child abuse", "minor abused", "pocso", "child rape", "childline"],
}

# Keywords indicating the user is in IMMEDIATE danger right now
_EMERGENCY_NARRATIVE_KW = [
    # Direct calls for help
    "help me now", "please help me", "please come help", "need help now",
    "need help right now", "right now please", "please come",
    # Attacker presence
    "he is here", "he's here", "she is here", "she's here",
    "they are here", "he has come", "she has come",
    # Being attacked RIGHT NOW
    "being attacked", "attacking me", "beating me now", "is beating me",
    "hurting me right now", "harming me now",
    # Lethal threat NOW
    "will kill me", "kill me now", "kill me right now", "trying to kill me",
    "going to kill me", "wants to kill me", "killing me",
    # Danger / confinement
    "in danger now", "in danger right now", "right now in danger",
    "save me", "can't escape", "trapped here", "cannot escape",
    # Following/stalking NOW
    "someone following me", "following me right now", "being followed now",
    # Distress phrases
    "please call police", "running away", "he is outside",
    # Hindi / Marathi / Tamil: calls for help only, so an ordinary past-tense
    # story does not trigger it.
    "मुझे बचाओ", "मुझे बचा लो", "अभी मार रहा", "मार डालेगा", "मला वाचवा",
    "मारून टाकेल", "என்னைக் காப்பாற்ற", "என்னை காப்பாற்ற", "கொன்றுவிடுவான்",
]


def _detect_safety_flags(text: str) -> list[str]:
    t = text.lower()
    return [f for f, kws in _SAFETY_KW.items() if any(k in t for k in kws)]


def _detect_immediate_danger(text: str) -> bool:
    """Return True if narrative suggests user is in danger RIGHT NOW."""
    t = text.lower()
    return any(kw in t for kw in _EMERGENCY_NARRATIVE_KW)


# Keywords for relative date detection
_RELATIVE_DATE_KW = {
    "today": ["today", "aaj", "this morning", "this evening", "this afternoon",
              "just now", "a few hours ago", "tonight"],
    "yesterday": ["yesterday", "kal", "last night", "last evening"],
    "last_week": ["last week", "pichle hafte", "a week ago"],
}


# ─── Helper validators ────────────────────────────────────────────────────────

# Location-type words that suggest a valid place answer
_PLACE_KW = [
    "road", "street", "nagar", "colony", "area", "sector", "phase", "block",
    "city", "town", "village", "district", "state", "tehsil", "taluk",
    "park", "market", "market", "station", "chowk", "bazaar", "marg", "lane",
    "near", "beside", "opposite", "behind", "in front", "next to",
    "at", "in the", "on the", "under", "inside", "outside", "between",
    "mall", "hospital", "school", "college", "office", "building", "flat",
    "house", "floor", "floor", "delhi", "mumbai", "bangalore", "bengaluru",
    "chennai", "hyderabad", "kolkata", "pune", "ahmedabad", "surat",
    "jaipur", "lucknow", "kanpur", "nagpur", "patna", "indore", "bhopal",
    "pin", "pincode", "zip", "highway", "nh-", "sh-", "bridge",
]

# Patterns that clearly indicate a non-place answer
_NON_PLACE_PATTERNS = [
    r"^how (do|can|will|should|would|to)",
    r"^what (is|are|was|were|should|would|can)",
    r"^why (is|are|was|did|should|would)",
    r"^(can|could|will|would|should|shall) (you|i|we|he|she|they)",
    r"^please (tell|explain|help|advise|suggest|let)",
    r"^i (want|need|don't|dont|wish|am|was|have|had)",
    r"^(not|na|none|nil|skip)",
]


_BARE_GPS_ANSWER_FILLER = {
    "yes", "yeah", "yep", "ya", "y", "ok", "okay", "sure", "fine", "no",
    "nope", "n", "please", "pls", "use", "my", "the", "gps", "location",
    "current", "share", "it", "that", "do", "dont", "don't", "want", "to",
    "correct", "right", "haan", "ha", "nahi", "theek", "hai",
}


def _is_bare_gps_answer(text: str) -> bool:
    """B-112: on web the GPS probe renders as a plain text box, so people
    answer the literal yes/no question ("Yes, use GPS") instead of giving a
    place. Such a reply carries NO location information: saving it as
    incident_gps_address put "Yes, use GPS" into the summary's Where line and
    the draft's Place of incident. True when every token is yes/no/GPS filler
    — "yes, near Ameerpet metro" keeps its place words and stays False."""
    tokens = re.findall(r"[a-zA-Z']+", (text or "").lower())
    if not tokens:
        return False  # digits or non-Latin text may be a real place; let B-111 logic judge it
    return all(t in _BARE_GPS_ANSWER_FILLER for t in tokens)


def _is_valid_place_response(text: str) -> bool:
    """Return True if text looks like a place description.

    B-111: a real Indian address ("Hassan Parthi, Warangal, Telangana,
    506371" was the exact 13 Nov Preview repro) was being misclassified as
    off-topic and parked, with the bot re-asking the same question and the
    final summary's "Where" field falling back to showing the bot's own
    meta-text instead of the address. Root cause: this function only ever
    accepted a longer answer if it happened to contain one of ~70 hardcoded
    generic descriptor words (road/street/nagar/...) or one of 15 major
    city names -- it had no notion of a state name, a district, a PIN code,
    or the comma-separated "locality, city, state[, PIN]" shape a real
    Indian address is overwhelmingly likely to take, so anything in that
    shape using a smaller city/town or no descriptor word at all (five
    tokens here, over the old 4-word allowance) fell through to the final
    "no keyword match = off-topic" catch-all.

    Fix: keep rejecting the same clear question/request/denial patterns
    (those are genuinely not place answers), but widen what counts as a
    place answer to also include (a) any PIN code / digit run, since a real
    address very often ends in one and the keyword list can never cover
    every India place name, and (b) any comma-separated, multi-segment
    answer, since that shape itself is strong evidence of an address even
    with zero keyword matches. Only a single-segment, keyword-less,
    digit-less, longer sentence that doesn't already match a question
    pattern is still treated as ambiguous and parked -- that's the
    genuinely-unclear case this function exists to catch.
    """
    if not text or len(text.strip()) < 3:
        return True  # accept very short answers (abbreviations etc.)
    t = text.lower().strip()
    # Reject clear non-place patterns (questions, requests, denials)
    for pat in _NON_PLACE_PATTERNS:
        if re.match(pat, t):
            return False
    # Accept if it contains any place keyword
    if any(kw in t for kw in _PLACE_KW):
        return True
    # Accept if it contains a PIN code or any other digit run -- real
    # addresses routinely include one (house/flat number, PIN code) and no
    # fixed keyword list can cover every district/city/state name in India.
    if re.search(r"\d", t):
        return True
    # Accept short answers (could be neighbourhood name, place abbreviation)
    if len(t.split()) <= 4:
        return True
    # Accept comma-separated, multi-segment text -- "locality, city, state"
    # is the standard shape of a real Indian address and is itself strong
    # evidence of a place answer, independent of any keyword match.
    if len([seg for seg in t.split(",") if seg.strip()]) >= 2:
        return True
    # Long, single-segment sentence with no location keywords, no digits,
    # and not matching a clear question/denial pattern either = genuinely
    # ambiguous; treat conservatively as off-topic so a clearly unrelated
    # ramble doesn't get stored as the incident location.
    return False


_WITNESS_KW = ["witness", "saw", "they were", "my friend", "present", "there"]
_VAGUE_WITNESS = ["yes", "yeah", "yep", "sure", "there were", "yes there",
                  "they were witnesses", "they are witnesses", "they were present",
                  "my friends were", "few people"]

# B-112: a user saying there were NO witnesses must never be treated as a
# "vague" (affirmative-but-unspecific) witness answer -- those two are
# opposites. Checked before anything else in _is_vague_witness_response.
_NO_WITNESS_PATTERNS = [
    r"^no\b", r"^none\b", r"^nobody\b", r"^no\s*one\b", r"^not\s*any\b",
    r"^nil\b", r"^n/?a\b", r"^no\s*witness", r"^not\s*that\s*i\s*(know|saw|am aware)",
    r"^don'?t\s*(know|think)\s*(of\s*)?any", r"^didn'?t\s*see\s*any",
]

# Common sentence-starter or generic words that are capitalised but are NOT person names
_COMMON_CAPS: set[str] = {
    "Yes", "No", "There", "They", "The", "This", "That", "Some", "My",
    "His", "Her", "Our", "We", "He", "She", "It", "But", "And", "Or",
    "Few", "Many", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight",
    "People", "Person", "Witnesses", "Witness", "Friends", "Neighbours",
    "Neighbors", "Bystanders", "Someone", "Anyone", "Everyone",
    "About", "Around", "Nearby", "Present",
}


def _is_witness_answer_in_accused_probe(text: str) -> bool:
    """Return True if an answer to 'who did this' is actually about witnesses."""
    t = text.lower().strip()
    return any(kw in t for kw in ["witness", "witnesses", "they were there",
                                   "they witnessed", "saw it", "they saw"])


def _is_vague_witness_response(text: str) -> bool:
    """Return True if witness answer is too vague (no names/numbers given).

    A witness answer is considered specific if it contains:
    - at least one digit run that looks like a phone number, OR
    - at least one capitalized word that is NOT a common English word
      (i.e., a real person name such as 'Ramesh', 'Priya', 'Suresh')

    B-112: a "no witnesses" answer is the OPPOSITE of a vague-but-affirmative
    one, and must never be treated as vague here. Before this fix, "No" (or
    "None", "Nobody", etc.) matched none of _VAGUE_WITNESS's affirmative
    prefixes, had no digit, and had no capitalised non-common word long
    enough to match the person-name regex -- so it fell through to this
    function's own "no phone number, no person name -> vague" default,
    triggering probe_witnesses_detail's "You mentioned witnesses were
    present..." follow-up even though the user said the opposite. Checked
    first, before anything else, so a negative answer short-circuits clean.
    """
    if not text:
        return True
    t = text.lower().strip()
    if any(re.match(pat, t) for pat in _NO_WITNESS_PATTERNS):
        return False
    # Very short or just "yes / yeah / sure"
    if len(t) < 30 and any(t.startswith(v) for v in _VAGUE_WITNESS):
        return True
    # Check for any digit sequence (phone numbers)
    has_digit = any(c.isdigit() for c in text)
    if has_digit:
        return False
    # Check for a real person name: capitalised word NOT in our common-caps exclusion list
    cap_words = re.findall(r"\b[A-Z][a-z]{2,}\b", text)
    has_person_name = any(w not in _COMMON_CAPS for w in cap_words)
    if has_person_name:
        return False
    # No phone number, no person name → vague
    return True


_PLACEHOLDER_PHONE = [
    r"^0+$",          # 000, 00000, 0000000000
    r"^1+$",          # 111...
    r"^9+$",
    r"^\d{1,4}$",     # too short (1–4 digits)
    r"^(n/?a|na|none|no|not available|unknown|skip)$",
    r"put as",        # "put as 00000"
    r"xxx+",
]


def _today() -> date:
    """Today in India. The server runs on UTC, so between midnight and 5:30 AM
    IST its own date is still yesterday's, and "today" was refused as a future
    date or written into the letter one day early."""
    return (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).date()


def _date_validation_error(text: str) -> Optional[str]:
    """
    DHARA-B009 / S1-5: Reject impossible calendar dates (e.g. 32/13/2026) and
    future dates (an incident can't be reported before it happens) before
    they reach a draft. Only flags a structured D/M/Y-style numeric pattern —
    free narrative ("last Monday", "Diwali week") has no such pattern and is
    accepted as-is for the LLM extractor to interpret.
    Returns None if the date is valid, else a user-facing error message.
    """
    m = re.search(r'\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b', text.strip())
    if not m:
        return None
    d, mo, y = m.groups()
    try:
        d_i, mo_i, y_i = int(d), int(mo), int(y)
        y_i = y_i + 2000 if y_i < 100 else y_i
        parsed = date(y_i, mo_i, d_i)
    except ValueError:
        return "That date doesn't look valid — please check the day and month (e.g. 15/03/2026)."
    if parsed > _today():
        return "That date is in the future — the incident date can't be after today. Please re-check (e.g. 15/03/2026)."
    return None


def _validate_date_input(text: str) -> bool:
    """Backward-compatible boolean wrapper around _date_validation_error."""
    return _date_validation_error(text) is None


def _validate_time_input(text: str) -> bool:
    """DHARA-B009: Reject impossible clock times (e.g. 25:90)."""
    m = re.search(r'\b(\d{1,2})[:.](\d{2})\b', text.strip())
    if not m:
        return True
    h, mi = int(m.group(1)), int(m.group(2))
    return h <= 23 and mi <= 59


_SPOKEN_DIGITS = {
    "zero": "0", "oh": "0", "o": "0", "one": "1", "two": "2", "three": "3",
    "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9",
}


def _spoken_phone_to_digits(text: str) -> str:
    """B-109: turn a spoken number ('nine eight four double five ...',
    'triple 0') into digits so a voice answer to the phone question
    validates like a typed one. Returns the input unchanged when it does not
    read as a spoken number (any other word present)."""
    if not text:
        return text
    tokens = re.findall(r"[a-zA-Z]+|\d+", text.lower())
    out, mult = [], 1
    for t in tokens:
        if t == "double":
            mult = 2
            continue
        if t == "triple":
            mult = 3
            continue
        if t.isdigit():
            out.append(t[0] * mult + t[1:] if mult > 1 else t)
        elif t in _SPOKEN_DIGITS:
            out.append(_SPOKEN_DIGITS[t] * mult)
        elif t in ("plus", "and", "dash", "hyphen", "space"):
            continue
        else:
            return text  # a non-number word — leave the answer as given
        mult = 1
    joined = "".join(out)
    return joined if joined else text


def _is_valid_phone(text: str) -> bool:
    """Return True if text looks like a real contact number."""
    if not text:
        return False
    t = text.strip().lower()
    # Match placeholder patterns
    for pat in _PLACEHOLDER_PHONE:
        if re.search(pat, t):
            return False
    # Extract digits only
    digits = re.sub(r"\D", "", text)
    if len(digits) == 12 and digits.startswith("91"):  # +91 in front
        digits = digits[2:]
    # Indian mobile: 10 digits, starts with 6-9
    if len(digits) == 10 and digits[0] in "6789":
        return True
    # Landline with STD (8-11 digits including STD code)
    if 8 <= len(digits) <= 11:
        return True
    return False


# ─── Date contradiction helpers ───────────────────────────────────────────────

_TODAY_KW = ["today", "aaj", "this evening", "this morning", "this afternoon",
             "just now", "a few hours", "tonight", "aaj raat", "aaj subah"]
_YESTERDAY_KW = ["yesterday", "kal", "last night", "last evening"]


def _narrative_mentions_today(text: str) -> bool:
    t = text.lower()
    return any(kw in t for kw in _TODAY_KW)


def _narrative_mentions_yesterday(text: str) -> bool:
    t = text.lower()
    return any(kw in t for kw in _YESTERDAY_KW)


def _has_date_conflict(narrative: str, extracted_date: Optional[str]) -> Optional[str]:
    """
    Returns the conflict message if there's a date contradiction, else None.
    Checks:
    - Narrative says "today" but extracted date != today
    - Narrative says "yesterday" but extracted date != yesterday
    - Extracted year differs significantly from current year
    """
    if not extracted_date:
        return None
    today = _today()
    today_str = today.isoformat()  # YYYY-MM-DD
    today_fmt = today.strftime("%d %B %Y")

    # Try to parse the extracted date
    parsed = None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            parsed = datetime.strptime(extracted_date.strip(), fmt).date()
            break
        except ValueError:
            continue

    if parsed is None:
        return None

    # Check 1: narrative says "today" but extracted date is not today
    if _narrative_mentions_today(narrative) and parsed != today:
        # Format the extracted date nicely
        parsed_fmt = parsed.strftime("%d %B %Y")
        return (
            f"You mentioned 'today' — did this happen on **{today_fmt}** (today) "
            f"or was it **{parsed_fmt}** as mentioned?"
        )

    # Check 2: narrative says "yesterday" but extracted date is not yesterday
    from datetime import timedelta
    yesterday = today - timedelta(days=1)
    if _narrative_mentions_yesterday(narrative) and parsed != yesterday:
        parsed_fmt = parsed.strftime("%d %B %Y")
        yesterday_fmt = yesterday.strftime("%d %B %Y")
        return (
            f"You mentioned 'yesterday' — did this happen on **{yesterday_fmt}** "
            f"or was it **{parsed_fmt}** as mentioned?"
        )

    # Check 3: extracted date is in the future (S1-5 — an incident can't be
    # reported before it happens)
    if parsed > today:
        parsed_fmt = parsed.strftime("%d %B %Y")
        return (
            f"I noted the date as {parsed_fmt}, which is in the future — "
            f"could you confirm the correct date? (Today is {today_fmt})"
        )

    # Check 4: extracted year is more than 1 year before today (likely LLM default)
    if abs(parsed.year - today.year) > 1:
        parsed_fmt = parsed.strftime("%d %B %Y")
        return (
            f"I noted the date as {parsed_fmt} — could you confirm the year? "
            f"(The current year is {today.year})"
        )

    return None


def _fmt_date_human(date_str: Optional[str]) -> Optional[str]:
    """B-119 fix: extract_slots_llm() is instructed (see _make_extract_sys())
    to put incident_date in ISO form (_today().isoformat(), e.g.
    "2026-11-15") when the narrative says 'today'/'yesterday'. That raw ISO
    string was then dropped straight into the "I calculated the incident
    happened on **...**" confirmation message instead of the human-readable
    "DD Month YYYY" form every other date message in this file already uses
    (see the parsed_fmt/today_fmt lines above) -- so the person saw a
    year-first numeric date instead of a plain-language one. Parses with the
    same format list _has_date_conflict() tries, and returns the original
    string unparsed (rather than raising or blanking the message) if nothing
    matches, so a confirm message is never left without a date."""
    if not date_str:
        return date_str
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(date_str.strip(), fmt).date().strftime("%d %B %Y")
        except ValueError:
            continue
    return date_str


# ─── Incident type keyword fallback classifier ────────────────────────────────

_INCIDENT_KW_MAP: dict[str, list[str]] = {
    "theft":     ["stolen", "steal", "stole", "theft", "chori", "pickpocket",
                  "missing phone", "missing wallet", "missing purse",
                  "grabbed my", "grabbed the", "snatched my", "took my phone",
                  "took my wallet", "took my bag", "took my laptop", "took my car",
                  "my phone was taken", "mobile stolen", "bike stolen", "car stolen"],
    "robbery":   ["robbery", "looted", "loot", "robbed",
                  "snatched at", "knife", "knifepoint", "gunpoint", "at gunpoint",
                  "at knifepoint", "threatened with", "threatened at"],
    "assault":   ["beat", "beaten", "hit me", "hit us", "punch", "kick", "slap",
                  "physical", "attacked", "attack", "assault", "maara", "pita",
                  "injury", "hospital", "fracture", "wound"],
    "harassment": ["harass", "bully", "bullied", "making fun", "mock",
                   "teas", "taunt", "verbal abuse", "insulted",
                   "humiliate", "intimidat", "menac", "mischief", "nuisance",
                   "eve teas", "ragging"],
    "cyber_fraud":["online", "fraud", "cyber", "upi", "payment", "bank",
                   "account", "otp", "phishing", "scam", "cheated online",
                   "fake website", "fake call", "whatsapp"],
    "domestic_violence": ["husband", "wife", "spouse", "domestic", "dowry",
                          "marital", "in-law", "inlaw", "gharelu", "498a", "cruelty"],
    "sexual_harassment": ["molest", "grope", "voyeur", "stalk", "follow me",
                          "sexual", "inappropriate touch", "eve teas"],
    "posh":      ["posh", "workplace harassment", "office harassment", "boss",
                  "manager harass", "colleague harass", "sexual harassment at work",
                  "internal complaints committee", "icc complaint"],
    "consumer_fraud": ["amazon", "flipkart", "myntra", "meesho", "consumer",
                       "e-commerce", "online shopping", "refund not received",
                       "defective product", "delivery fraud", "fake product",
                       "never delivered", "wrong product", "consumer court"],
    "murder":    ["killed", "death", "murder", "dead", "die", "hataaya"],
}

# ─── Module-specific welcome messages (shown when user pre-selects a module) ──
_MODULE_WELCOME: dict[str, dict[str, str]] = {
    "cybercrime": {
        "en": "🔐 I'll help you file a Cybercrime complaint.\n\nThis covers: online fraud, UPI/banking scams, hacking, social media abuse, and sextortion.\n\n📞 If you lost money, call the Cybercrime Helpline 1930 first. You can also report at cybercrime.gov.in.",
        "hi": "🔐 मैं आपकी साइबर अपराध की शिकायत दर्ज करने में मदद करूंगा।\n\nइसमें शामिल है: ऑनलाइन धोखाधड़ी, UPI/बैंकिंग घोटाले, हैकिंग, सोशल मीडिया दुरुपयोग।\n\n📞 पहले Cybercrime Helpline 1930 पर कॉल करें।",
        "mr": "🔐 मी तुम्हाला सायबर गुन्ह्याची तक्रार दाखल करण्यात मदत करेन।\n\nयामध्ये समाविष्ट आहे: ऑनलाइन फसवणूक, UPI/बँकिंग घोटाळे.\n\n📞 प्रथम Cybercrime Helpline 1930 वर कॉल करा.",
        "ta": "🔐 சைபர் கிரைம் புகார் பதிவு செய்ய உங்களுக்கு உதவுகிறேன்.\n\n📞 முதலில் Cybercrime Helpline 1930 ஐ அழையுங்கள்.",
    },
    "domestic_violence": {
        "en": "🏠 I'll help you file a complaint under the Protection of Women from Domestic Violence Act and BNS Section 85 (cruelty).\n\n📞 Women Helpline: 181 (24×7 FREE)\n📞 NCW: 7827170170",
        "hi": "🏠 मैं घरेलू हिंसा और BNS धारा 85 के तहत शिकायत दर्ज करने में मदद करूंगा।\n\n📞 महिला हेल्पलाइन: 181 (24×7 मुफ्त)",
        "mr": "🏠 मी घरगुती हिंसाचार कायदा आणि BNS कलम 85 अंतर्गत तक्रार दाखल करण्यात मदत करेन.\n\n📞 महिला हेल्पलाइन: 181",
        "ta": "🏠 குடும்ப வன்முறை சட்டம் மற்றும் BNS பிரிவு 85 கீழ் புகார் பதிவு செய்ய உதவுகிறேன்.\n\n📞 மகளிர் உதவி எண்: 181",
    },
    "theft": {
        "en": "📱 I'll help you file a Theft / Robbery / Burglary complaint under BNS Sections 303–310.\n\nTip: Note your device's IMEI (dial *#06#) — it helps police trace stolen phones.",
        "hi": "📱 मैं BNS धारा 303-310 के तहत चोरी / डकैती / सेंधमारी की शिकायत दर्ज करने में मदद करूंगा।\n\nटिप: अपने डिवाइस का IMEI नोट करें (*#06# डायल करें)।",
        "mr": "📱 मी BNS कलम 303-310 अंतर्गत चोरी / दरोडा / घरफोडीची तक्रार दाखल करण्यात मदत करेन.",
        "ta": "📱 BNS பிரிவு 303-310 கீழ் திருட்டு / கொள்ளை புகார் பதிவு செய்ய உதவுகிறேன்.",
    },
    "posh": {
        "en": "👔 I'll help you file a POSH complaint (Workplace Sexual Harassment) under BNS Section 74, 75 and the POSH Act, 2013.\n\n⚖️ Your employer is legally required to have an Internal Complaints Committee (ICC). You may file there first, OR directly with the police.",
        "hi": "👔 मैं BNS धारा 74, 75 और POSH अधिनियम 2013 के तहत कार्यस्थल यौन उत्पीड़न की शिकायत दर्ज करने में मदद करूंगा।",
        "mr": "👔 मी BNS कलम 74, 75 आणि POSH कायदा 2013 अंतर्गत कामाच्या ठिकाणी लैंगिक छळाची तक्रार दाखल करण्यात मदत करेन.",
        "ta": "👔 BNS பிரிவு 74, 75 மற்றும் POSH சட்டம் 2013 கீழ் பணியிட பாலியல் தொல்லை புகார் பதிவு செய்ய உதவுகிறேன்.",
    },
    "consumer_fraud": {
        "en": "💳 I'll help you file a Consumer / Banking Fraud complaint under BNS Section 318 (cheating) and the Consumer Protection Act, 2019.\n\n📞 National Consumer Helpline: 1915\n🌐 consumerhelpline.gov.in",
        "hi": "💳 मैं BNS धारा 318 (धोखाधड़ी) और उपभोक्ता संरक्षण अधिनियम 2019 के तहत शिकायत दर्ज करने में मदद करूंगा।\n\n📞 राष्ट्रीय उपभोक्ता हेल्पलाइन: 1915",
        "mr": "💳 मी BNS कलम 318 आणि ग्राहक संरक्षण कायदा 2019 अंतर्गत तक्रार दाखल करण्यात मदत करेन.\n\n📞 राष्ट्रीय ग्राहक हेल्पलाइन: 1915",
        "ta": "💳 BNS பிரிவு 318 மற்றும் நுகர்வோர் பாதுகாப்பு சட்டம் 2019 கீழ் புகார் பதிவு செய்ய உதவுகிறேன்.\n\n📞 தேசிய நுகர்வோர் உதவி எண்: 1915",
    },
}

# ─── BNS section heading translations ────────────────────────────────────────
_BNS_HEADING_TRANS: dict[str, dict[str, str]] = {
    "74":  {"hi": "महिला की लज्जा भंग", "mr": "स्त्रीची लज्जाभंग", "ta": "பெண்ணின் கற்பை அழிக்கும் முயற்சி", "te": "మహిళ మర్యాద హాని", "kn": "ಮಹಿಳೆ ಮರ್ಯಾದೆ ಭಂಗ"},
    "75":  {"hi": "यौन उत्पीड़न", "mr": "लैंगिक छळ", "ta": "பாலியல் தொல்லை", "te": "లైంగిక వేధింపు", "kn": "ಲೈಂಗಿಕ ಕಿರುಕುಳ"},
    "77":  {"hi": "दृश्यरतिकता", "mr": "अश्लील छायाचित्रण", "ta": "ஒட்டுவேடிக்கை", "te": "అసభ్య చిత్రీకరణ", "kn": "ಅಶ್ಲೀಲ ಚಿತ್ರೀಕರಣ"},
    "78":  {"hi": "पीछा करना", "mr": "पाठलाग करणे", "ta": "பின்தொடர்தல்", "te": "వెంబడించడం", "kn": "ಹಿಂಬಾಲಿಸುವಿಕೆ"},
    "85":  {"hi": "पति या रिश्तेदारों द्वारा क्रूरता", "mr": "पती किंवा नातेवाईकांकडून क्रौर्य", "ta": "கணவன் அல்லது உறவினர்களால் கொடுமை", "te": "భర్త లేదా బంధువుల క్రూరత్వం", "kn": "ಪತಿ ಅಥವಾ ಸಂಬಂಧಿಕರಿಂದ ಕ್ರೌರ್ಯ"},
    "101": {"hi": "हत्या", "mr": "खून", "ta": "கொலை", "te": "హత్య", "kn": "ಕೊಲೆ"},
    "109": {"hi": "हत्या का प्रयास", "mr": "खुनाचा प्रयत्न", "ta": "கொலை முயற்சி", "te": "హత్యా ప్రయత్నం", "kn": "ಕೊಲೆ ಪ್ರಯತ್ನ"},
    "115": {"hi": "स्वैच्छिक चोट", "mr": "ऐच्छिक दुखापत", "ta": "விருப்பமான காயம்", "te": "స్వచ్ఛంద గాయం", "kn": "ಸ್ವಯಂಪ್ರೇರಿತ ಗಾಯ"},
    "117": {"hi": "स्वेच्छा से गंभीर चोट पहुँचाना", "mr": "इच्छापूर्वक गंभीर दुखापत करणे", "ta": "வேண்டுமென்றே கடுமையான காயம் ஏற்படுத்துதல்"},
    "303": {"hi": "चोरी", "mr": "चोरी", "ta": "திருட்டு", "te": "దొంగతనం", "kn": "ಕಳ್ಳತನ"},
    "304": {"hi": "झपटमारी", "mr": "हिसकावून नेणे (स्नॅचिंग)", "ta": "பறித்துச் செல்லுதல்"},
    "309": {"hi": "लूट", "mr": "जबरी चोरी", "ta": "கொள்ளை", "te": "దోపిడీ", "kn": "ದರೋಡೆ"},
    "310": {"hi": "डकैती", "mr": "दरोडा", "ta": "கும்பல் கொள்ளை", "te": "దొంగల ముఠా దోపిడీ", "kn": "ಡಕಾಯಿತಿ"},
    "316": {"hi": "आपराधिक विश्वासघात", "mr": "फौजदारी विश्वासघात", "ta": "நம்பிக்கை துரோகம்", "te": "నమ్మకద్రోహం", "kn": "ನಂಬಿಕೆ ದ್ರೋಹ"},
    "318": {"hi": "धोखाधड़ी", "mr": "फसवणूक", "ta": "மோசடி", "te": "మోసం", "kn": "ವಂಚನೆ"},
    "351": {"hi": "आपराधिक धमकी", "mr": "फौजदारी धमकी", "ta": "குற்றவியல் மிரட்டல்", "te": "నేర బెదిరింపు", "kn": "ಕ್ರಿಮಿನಲ್ ಬೆದರಿಕೆ"},
    "352": {"hi": "जानबूझकर अपमान", "mr": "जाणूनबुजून अपमान", "ta": "வேண்டுமென்றே அவமானம்", "te": "ఉద్దేశపూర్వక అవమానం", "kn": "ಉದ್ದೇಶಪೂರ್ವಕ ಅವಮಾನ"},
}


def _translate_bns_heading(section_number: str, heading: str, language: str) -> str:
    """Return translated BNS section heading if available, else original English."""
    if language in ("en", "english", ""):
        return heading
    trans = _BNS_HEADING_TRANS.get(str(section_number), {})
    return trans.get(language, heading)


# DHARA-P0-1: generic words that must not ADD an incident type on top of the
# LLM's classification (e.g. "no injury, no hospital" was adding assault,
# "paid by UPI" was adding cyber fraud, "my husband" was adding domestic
# violence). They still count when the LLM returns nothing.
_KW_WEAK: set[str] = {
    "injury", "hospital", "physical", "attack", "wound",
    "online", "bank", "account", "payment", "whatsapp", "upi", "otp",
    "husband", "wife", "spouse", "boss", "follow me",
}
_KW_NEG_BEFORE = ("no", "not", "without", "never", "didn't", "did not",
                  "wasn't", "was not", "nobody", "no one", "nahi", "nahin")
_KW_NEG_AFTER = ("nahi", "nahin", "नहीं", "नही", "नाही", "இல்லை")


def _kw_negated(t: str, i: int, kw: str) -> bool:
    """True when the keyword at index i is negated within its own clause."""
    before = t[max(0, i - 30):i]
    for sep in (".", ",", ";", "!", "?", " but ", " and ", "\n"):
        if sep in before:
            before = before.rsplit(sep, 1)[-1]
    words = re.findall(r"[\w']+", before)
    joined = " ".join(words)
    if any(re.search(r"(^| )" + re.escape(n) + r"( |$)", joined) for n in _KW_NEG_BEFORE):
        return True
    after = t[i + len(kw):i + len(kw) + 20]
    after = re.split(r"[.,;!?]", after)[0]
    return any(n in after for n in _KW_NEG_AFTER)


def _keyword_classify(narrative: str, strong_only: bool = False) -> list[str]:
    """Fast keyword-based incident type classification as a fallback.

    DHARA-P0-1: negation-aware; strong_only skips generic words (used when
    merging on top of an LLM classification).
    """
    t = narrative.lower()
    found: list[str] = []
    for itype, kws in _INCIDENT_KW_MAP.items():
        for kw in kws:
            if strong_only and kw in _KW_WEAK:
                continue
            start, hit = 0, False
            while True:
                i = t.find(kw, start)
                if i < 0:
                    break
                if not _kw_negated(t, i, kw):
                    hit = True
                    break
                start = i + 1
            if hit:
                found.append(itype)
                break
    return found if found else ["other"]


# DHARA-P0-2: yes/no answers in English, Hindi, Marathi and Tamil (typed,
# spoken or tapped). The old startswith("yes") check saved every non-English
# "yes" as "no".
_YES_WORDS = {"yes", "yeah", "yep", "y", "haan", "han", "haa", "ha", "ji",
              "हाँ", "हां", "हा", "जी", "होय", "हो", "ஆம்", "ஆமாம்", "aam", "aama", "hoy"}
_NO_WORDS = {"no", "nope", "n", "nahi", "nahin", "na", "नहीं", "नही", "ना",
             "नाही", "இல்லை", "illai", "illa"}


def _is_affirmative(text: str) -> bool:
    tokens = [w for w in re.split(r"[\s,.!?:;\-—–]+", (text or "").lower().strip()) if w]
    if not tokens:
        return False
    if tokens[0] in _NO_WORDS:
        return False
    if tokens[0] in _YES_WORDS:
        return True
    ts = set(tokens)
    if ts & _NO_WORDS:
        return False
    return bool(ts & _YES_WORDS)


def _is_negative(text: str) -> bool:
    tokens = [w for w in re.split(r"[\s,.!?:;\-—–]+", (text or "").lower().strip()) if w]
    return bool(tokens) and tokens[0] in _NO_WORDS


# B-75: probe_stolen_phone_imei used to unconditionally re-ask "Was a phone
# stolen?" for every theft case, even though the citizen had just listed the
# stolen items in probe_theft_items a question earlier — redundant whenever
# that list didn't mention a phone at all (e.g. "wallet with cash, laptop").
_PHONE_MENTION_RE = re.compile(r"\b(phone|mobile|iphone|smartphone|handset|cell\s*phone)s?\b", re.IGNORECASE)


_PHONE_WORDS = ("फोन", "फ़ोन", "मोबाइल", "मोबाईल", "போன்", "தொலைபேசி", "மொபைல்")


def _mentions_phone(text: Optional[str]) -> bool:
    return bool(text) and bool(_PHONE_MENTION_RE.search(text) or any(w in text for w in _PHONE_WORDS))


# B-75: the "Q X/Y" counter's total was recomputed fresh every turn from
# done_count + current + len(remaining). Several probes get conditionally
# dropped mid-flow once an earlier answer makes them irrelevant (e.g.
# probe_assault_mlc dropped after "no injury", or the phone/SIM probes
# dropped above after a non-phone theft-items answer) -- each drop shrank
# the live total, so a citizen could see "Q 9/12" then "Q 9/11" a turn
# later, which reads as the bot losing track rather than narrowing down
# real follow-ups. Track the highest total ever shown for this session and
# never report lower than that, so the counter only ever grows or holds.
async def _progress_total(db, sid: str, prior_max: int, done_count: int, remaining_len: int) -> int:
    computed = done_count + 1 + remaining_len
    total = max(computed, prior_max)
    if total != prior_max:
        await db.fir_sessions.update_one({"session_id": sid}, {"$set": {"probe_max_total": total}})
    return total


# ─── Probe question definitions ───────────────────────────────────────────────
PROBE_Q: dict[str, dict] = {
    "probe_date": {
        "message": "When did this happen?\nThe date and a rough time, like \"yesterday, 7 pm\".",
        "slot": "incident_date", "input_type": INPUT_VOICE_TEXT, "skip_label": "I don't remember",
    },
    "probe_time": {
        "message": "About what time did this happen?",
        "slot": "incident_time", "input_type": INPUT_VOICE_TEXT, "skip_label": "I don't remember",
    },
    "probe_place_text": {
        "message": "Where did this happen?\nThe area and city, and anything that helps find it, like a landmark or bus number.",
        "slot": "incident_place_text", "input_type": INPUT_VOICE_TEXT,
    },
    "probe_place_gps": {
        "message": "Would you like to pinpoint the exact incident location using GPS?\n(Helps the police identify the exact spot — optional)",
        "slot": "incident_gps", "input_type": INPUT_GPS,
        "skip_label": "No, text description is enough",
    },
    # ── Incident-specific ─────────────────────────────────────────────────────
    "probe_theft_items": {
        "message": "What was stolen, and roughly what was it worth?\nFor example: phone ₹20,000, wallet with ₹3,000.",
        "slot": "theft_items", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip",
    },
    "probe_injury": {
        "message": "Was anyone hurt?",
        "slot": "injury", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Yes — injuries occurred", "No — no injuries"],
    },
    "probe_assault_mlc": {
        "message": "Did you go to a hospital or doctor?\nIf you have the hospital paper (Medico-Legal Certificate, MLC), please mention it.",
        "slot": "assault_mlc", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip",
    },
    "probe_cyber_amount": {
        "message": "How much money was lost, and from which bank account or UPI ID did it go?\nFor example: ₹20,000 by UPI from my SBI account ending 1234. The last 4 digits are enough.",
        "slot": "cyber_amount", "input_type": INPUT_VOICE_TEXT, "skip_label": "No money was lost",
    },
    "probe_harassment_online": {
        "message": "Did this harassment happen online, in person, or both?",
        "slot": "harassment_mode", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Online only", "In person only", "Both online and in person"],
    },
    # ── Common optional slots ─────────────────────────────────────────────────
    "probe_accused": {
        "message": "Do you know who did this?\nA name, or what they looked like.",
        "slot": "accused", "input_type": INPUT_VOICE_TEXT, "skip_label": "Not known",
    },
    "probe_witnesses": {
        "message": "Did anyone else see it?\nIf yes, their names or phone numbers, if you have them.",
        "slot": "witnesses", "input_type": INPUT_VOICE_TEXT, "skip_label": "No witnesses",
    },
    "probe_witnesses_detail": {
        "message": "You mentioned witnesses were present — could you share their names or contact numbers so the police can reach them?",
        "slot": "witnesses_detail", "input_type": INPUT_VOICE_TEXT,
        "skip_label": "Not available right now",
    },
    "probe_evidence": {
        "message": "Do you have any photos, videos, bills or screenshots to add?\nUp to 10 files.",
        "slot": None, "input_type": INPUT_EVIDENCE,
        "skip_label": "No evidence to upload",
    },
    # ── Informant details (always required for the final draft) ───────────────
    "probe_informant_name": {
        "message": "Almost done. What is your full name?",
        "slot": "informant_name", "input_type": INPUT_VOICE_TEXT,
    },
    "probe_informant_address": {
        "message": "What is your full address?\nHouse number, street, area, city and PIN code.",
        "slot": "informant_address", "input_type": INPUT_VOICE_TEXT,
    },
    "probe_informant_phone": {
        "message": "What mobile number can the police reach you on?",
        # B-109 (21 Nov retest): mic offered on the phone question too. Safe:
        # a transcript lands in the editable composer before it is sent, and
        # spoken digits are normalised by _spoken_phone_to_digits().
        "slot": "informant_phone", "input_type": INPUT_VOICE_TEXT,
    },
    "probe_informant_phone_retry": {
        "message": "That number doesn't look right. Please type your 10-digit mobile number.",
        "slot": "informant_phone", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip — I'll share it at the station",
    },
    # ── New incident-specific probes ──────────────────────────────────────────
    "probe_force_used": {
        "message": "Did they use force, a threat or a weapon?\nFor example: pushed you or showed a knife.",
        "slot": "force_used", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Yes, force was used", "No, no force"],
    },
    "probe_stolen_phone_imei": {
        "message": "Was a phone stolen? If yes, do you know the IMEI number?\n(Dial *#06# or check Settings → About. Helps police trace and block the device)",
        "slot": "stolen_phone_imei", "input_type": INPUT_TEXT,
        "skip_label": "No phone stolen / Don't know IMEI",
    },
    # B-75: shown instead of the above when the theft-items answer already
    # named a phone -- the citizen already told us a phone was stolen, so
    # this only asks the one new thing (IMEI) instead of re-asking "was a
    # phone stolen?" with a skip label that would otherwise contradict what
    # they just said.
    "probe_stolen_phone_imei_confirmed": {
        "message": "Do you know the stolen phone's IMEI number? It helps the police trace it.\nIt is printed on the phone's box or bill.",
        "slot": "stolen_phone_imei", "input_type": INPUT_TEXT,
        "skip_label": "Don't know IMEI",
    },
    "probe_sim_blocked": {
        "message": "If a SIM card was stolen with the phone, have you blocked it yet?\n(Call your telecom operator's helpline to block: Airtel 121 / Jio 198 / BSNL 1500)",
        "slot": "sim_blocked", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Yes, SIM blocked", "Not yet — I'll do it now", "No SIM was stolen"],
    },
    "probe_incident_place_detail": {
        "message": "Any additional location details?\n(e.g., bus number/route, train compartment, exact seat, vehicle registration)",
        "slot": "incident_place_detail", "input_type": INPUT_VOICE_TEXT,
        "skip_label": "No additional details",
    },
    "probe_transaction_ids": {
        "message": "Do you have the transaction ID or UTR number?\nIt is in the bank SMS or in your payment app.",
        "slot": "transaction_ids", "input_type": INPUT_TEXT,
        "skip_label": "Don't have them right now",
    },
    "probe_scammer_contact": {
        "message": "Do you know anything about the person who did this?\nA name, phone number, UPI ID, account or website. Anything helps.",
        "slot": "scammer_contact", "input_type": INPUT_TEXT,
        "skip_label": "Don't have any contact details",
    },
    # ── Domestic Violence specific ─────────────────────────────────────────────
    "probe_dv_duration": {
        "message": "How long has this been happening?\n(e.g., 3 months, 2 years)",
        "slot": "dv_duration", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip",
    },
    "probe_dv_children": {
        "message": "Are there children under 18 at home who are affected?\nYou don't need to share their names.",
        "slot": "dv_children", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Yes, children are affected", "No children involved"],
    },
    # ── POSH / Workplace Harassment specific ─────────────────────────────────
    "probe_posh_employer": {
        "message": "What is your company's name, and where is the office?",
        "slot": "posh_employer", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip",
    },
    "probe_posh_role": {
        "message": "What is your job there, and what is the job of the person who did this?",
        "slot": "posh_role", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip",
    },
    "probe_posh_icc": {
        "message": "Have you already told your company's Internal Complaints Committee (ICC)?",
        "slot": "posh_icc", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Yes — ICC complaint filed", "No — filing directly with police", "No ICC at my workplace"],
    },
    # ── Consumer / Banking Fraud specific ────────────────────────────────────
    "probe_consumer_company": {
        "message": "Which company or seller was it?\nAdd the order number, phone number or website if you have them.",
        "slot": "consumer_company", "input_type": INPUT_VOICE_TEXT, "skip_label": "Skip",
    },
    "probe_consumer_order_id": {
        "message": "Do you have an order ID, transaction reference, or complaint number from the company?",
        "slot": "consumer_order_id", "input_type": INPUT_TEXT,
        "skip_label": "Don't have one",
    },
    "probe_date_confirm": {
        # message is set dynamically when this probe is served
        "message": "Could you confirm the date of the incident?",
        "slot": "incident_date", "input_type": INPUT_QUICK_REPLY,
        "quick_replies": ["Yes, that's correct", "No, let me correct the date"],
        "skip_label": "Keep as is",
    },
}

# ─── Incident type → BNS section mapping (Citation Guard source-of-truth) ─────
# FIX v3.1: BNS 77 (Voyeurism) and 78 (Stalking) removed from general "harassment".
# They are now in dedicated subtypes only.
INCIDENT_SECTIONS: dict[str, list[str]] = {
    "theft":              ["303"],
    "robbery":            ["309"],  # B010: 310 (dacoity) needs a confirmed 5+ person group, never assumed
    "assault":            ["115", "117"],
    "harassment":         ["351", "352"],          # Criminal intimidation + Intentional insult
    "sexual_harassment":  ["74", "75", "77", "78", "351"],  # Sexual offences
    "stalking":           ["78"],
    "cyber_fraud":        ["318"],
    "domestic_violence":  ["85"],
    "posh":               ["74", "75", "78", "351"],  # POSH + Criminal intimidation + Stalking
    "consumer_fraud":     ["318", "316"],             # Cheating + Criminal breach of trust
    "murder":             ["101", "109"],
    "other":              [],
}
# A section in this table is suggested only when the person's own words
# mention the fact it depends on. The letter goes out over their signature,
# so it must not name grievous hurt, voyeurism, stalking, touching or a
# threat that they never described.
_NEEDS_WORDS: dict[str, tuple[str, ...]] = {
    "117": ("fractur", "broken bone", "bone broke", "broke my", "broke her", "broke his", "dislocat",
            "lost a tooth", "lost my tooth", "teeth broke", "tooth broke", "lost sight", "lost hearing",
            "हड्डी", "फ्रैक्चर", "हाड", "எலும்பு"),
    "74": ("touch", "grop", "molest", "grab", "pull", "push", "hugg", "kiss", "forced himself",
           "छुआ", "छेड़", "पकड़", "स्पर्श", "हात लाव", "தொட்ட"),
    "77": ("voyeur", "secretly record", "secretly film", "hidden camera", "spy cam", "recorded me",
           "filmed me", "took photos of me", "took my photo", "took my video", "bathroom", "changing room",
           "वीडियो बना", "फोटो खींच", "व्हिडिओ काढ", "फोटो काढ"),
    "78": ("stalk", "follow", "keeps calling", "keeps messaging", "repeatedly call", "repeatedly messag",
           "watching me", "waits outside", "पीछा", "पाठलाग", "பின்தொடர"),
    "351": ("threat", "blackmail", "warned me", "will kill", "kill me", "harm me", "ruin my",
            "धमक", "धमकी", "மிரட்ட"),
}
_NEEDS_WORDS_FOR: set[str] = {"assault", "sexual_harassment", "posh"}


def _stated(slots: dict, section: str) -> bool:
    """True when the person's own answers mention what this section needs."""
    said = " ".join(
        str(slots.get(k) or "") for k in ("description", "injury", "assault_mlc", "words_or_threats", "harassment_mode")
    ).lower()
    return any(w in said for w in _NEEDS_WORDS[section])


# Sections dropped when user confirmed NO injury
_INJURY_REQUIRED: set[str] = {"115", "117", "124"}
# Sections dropped when user confirmed NO property loss
_PROPERTY_REQUIRED: set[str] = {"303", "309", "310"}
# DHARA-B010: Robbery (309) and dacoity (310) require force/threat as a
# material element — never assumed. Dropped when the citizen explicitly
# said no force/threat/weapon was used.
_FORCE_REQUIRED: set[str] = {"309"}


def _is_label(text: Optional[str], key: str) -> bool:
    """True when text is the button `key` in any language."""
    t = (text or "").strip().lower()
    return bool(t) and t in {v.strip().lower() for v in _STATIC_TRANS.get(key, {}).values()}


def _said_no(value) -> bool:
    """True only for an actual "no". An empty slot is not a "no": the old
    str(None) check read "None" as one and dropped the theft sections."""
    return isinstance(value, str) and _is_negative(value)


_ONLINE_TYPES = {"cyber_fraud", "consumer_fraud"}


def _online_only(incident_types: list[str]) -> bool:
    kinds = set(incident_types) - {"other"}
    return bool(kinds) and kinds <= _ONLINE_TYPES


def _apply_known_facts(slots: dict, incident_types: list[str]) -> list[str]:
    """Follow the same rules for facts read from the story as for answers:
    theft with force is also robbery, and nothing phone-related is asked when
    the stolen items include no phone."""
    types = list(incident_types)
    if "theft" in types and slots.get("force_used") == "yes" and "robbery" not in types:
        types.append("robbery")
    if slots.get("theft_items") and not _mentions_phone(slots["theft_items"]) \
            and slots.get("stolen_phone_imei") is None:
        slots["stolen_phone_imei"] = "N/A — no phone reported stolen"
    return types


def _own_phone_stolen(slots: dict, from_profile: list[str]) -> bool:
    """The profile number may be the SIM that was just stolen. Forget it, so
    the police are given a number the person can answer."""
    if "informant_phone" in from_profile and _mentions_phone(slots.get("theft_items")):
        from_profile.remove("informant_phone")
        slots["informant_phone"] = None
        return True
    return False


def _build_probe_queue(
    slots: dict, incident_types: list[str],
    date_conflict_msg: Optional[str] = None,
    relative_date_display: Optional[str] = None,
) -> list[str]:
    """Questions still needed, in order. Only asks what the story, the profile
    and earlier answers did not already give, and never the same thing twice.

    People reach this in distress, so related questions are asked together:
    date with time, place with its landmark and location button, company with
    its order number. A date worked out from "today" or "yesterday" is checked
    in the summary instead of in a question of its own."""
    has = lambda key: slots.get(key) not in (None, "")  # noqa: E731
    types = set(incident_types)
    online = _online_only(incident_types)
    taken = bool(types & {"theft", "robbery"})
    q: list[str] = []

    if not has("incident_date"):
        q.append("probe_date")
    elif not has("incident_time"):
        q.append("probe_time")
    if not has("incident_place_text"):
        q.append("probe_place_text")

    if taken:
        if not has("theft_items"):
            q.append("probe_theft_items")
        if "robbery" not in types and not has("force_used"):
            q.append("probe_force_used")
        if not has("stolen_phone_imei"):
            q.append("probe_stolen_phone_imei_confirmed" if _mentions_phone(slots.get("theft_items"))
                     else "probe_stolen_phone_imei")
    if types & {"assault", "robbery"}:
        if not has("injury"):
            q.append("probe_injury")
        elif slots.get("injury") == "yes" and not has("assault_mlc"):
            q.append("probe_assault_mlc")
    if types & _ONLINE_TYPES:
        if "consumer_fraud" in types:
            if not has("consumer_company"):
                q.append("probe_consumer_company")
            elif not has("consumer_order_id"):
                q.append("probe_consumer_order_id")
        if not has("cyber_amount"):
            q.append("probe_cyber_amount")
        if not has("transaction_ids"):
            q.append("probe_transaction_ids")
        if "consumer_fraud" not in types and not has("scammer_contact"):
            q.append("probe_scammer_contact")
    if types & {"harassment", "sexual_harassment"} and "posh" not in types and not has("harassment_mode"):
        q.append("probe_harassment_online")
    if "domestic_violence" in types:
        if not has("dv_duration"):
            q.append("probe_dv_duration")
        if not has("dv_children"):
            q.append("probe_dv_children")
    if "posh" in types:
        if not has("posh_employer"):
            q.append("probe_posh_employer")
        if not has("posh_role"):
            q.append("probe_posh_role")
        if not has("posh_icc"):
            q.append("probe_posh_icc")
    if not online:
        if not has("accused"):
            q.append("probe_accused")
        if not has("witnesses"):
            q.append("probe_witnesses")
    q.append("probe_evidence")
    if not has("informant_name"):
        q.append("probe_informant_name")
    if not has("informant_address"):
        q.append("probe_informant_address")
    if not has("informant_phone"):
        q.append("probe_informant_phone")
    return list(dict.fromkeys(q))


_TIME_RE = re.compile(
    r"(?:\b(?:at|around|about|by)\s+)?"
    r"(\b\d{1,2}[:.]\d{2}(?!\d|[./-]\d)\s*(?:am|pm|a\.m\.?|p\.m\.?)?"
    r"|\b\d{1,2}\s*(?:am|pm|a\.m\.?|p\.m\.?)(?![a-z])"
    r"|\b\d{1,2}\s*o'?clock"
    r"|(?:सुबह|दोपहर|शाम|रात|सकाळी|दुपारी|संध्याकाळी|रात्री)(?:\s+को)?\s*\d{1,2}(?:[:.]\d{2})?\s*(?:बजे|वाजता)?"
    r"|(?:காலை|மதியம்|மாலை|இரவு)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:மணிக்கு|மணி)?"
    r"|\d{1,2}(?:[:.]\d{2})?\s*(?:बजे|वाजता|மணிக்கு|மணி))",
    re.IGNORECASE,
)


def _split_date_time(text: str) -> tuple[str, Optional[str]]:
    """'20/12/2026 7:30 PM' -> ('20/12/2026', '7:30 PM'). A dotted date such
    as 20.12.2026 is left alone. No time found -> (text, None)."""
    t = (text or "").strip()
    masked = re.sub(r"\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b", lambda x: "x" * len(x.group()), t)
    found = _TIME_RE.search(masked)
    if not found:
        return t, None
    when = t[found.start(1):found.end(1)].strip()
    rest = re.sub(r"\s{2,}", " ", t[:found.start()] + " " + t[found.end():]).strip(" ,.-")
    return rest, when


_RELATIVE_DAYS = [
    (2, ("day before yesterday", "परसों", "परवा", "நேற்று முன்தினம்")),
    (1, ("yesterday", "last night", "कल", "काल", "நேற்று")),
    (0, ("today", "tonight", "this morning", "this evening", "आज", "இன்று")),
]


def _absolute_date(text: str) -> str:
    """'yesterday evening' -> '23 December 2026, evening', so the letter never
    says "yesterday". Hindi "कल" can also mean tomorrow, but an incident is
    always in the past. Anything else is returned unchanged."""
    t = (text or "").strip()
    try:
        return datetime.strptime(t, "%Y-%m-%d").strftime("%d %B %Y")
    except ValueError:
        pass
    low = t.lower()
    for days, words in _RELATIVE_DAYS:
        for w in words:
            if low == w or low.startswith((w + " ", w + ",")):
                day = (_today() - timedelta(days=days)).strftime("%d %B %Y")
                part = {"last night": "night", "tonight": "night", "this morning": "morning",
                        "this evening": "evening"}.get(w, "")
                rest = t[len(w):].strip(" ,.")
                extra = " ".join(x for x in (part, rest) if x)
                return f"{day}, {extra}" if extra else day
    return t


def _place_text(slots: dict) -> Optional[str]:
    """The place in the person's own words, with the shared location beside
    it. The location used to replace the words, which lost the landmark."""
    typed = slots.get("incident_place_text")
    typed = str(typed).strip() if typed and _is_valid_place_response(str(typed)) else None
    addr = slots.get("incident_gps_address")
    addr = str(addr).strip() if addr and _is_valid_place_response(str(addr)) else None
    if typed and addr and typed != addr:
        return f"{typed} (location shared: {addr})"
    return typed or addr


# ─── Nominatim reverse geocoding ─────────────────────────────────────────────
async def reverse_geocode(lat: float, lng: float) -> Optional[str]:
    """Convert GPS coordinates → human-readable address via OpenStreetMap Nominatim."""
    try:
        async with httpx.AsyncClient(timeout=7.0) as client:
            r = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={"format": "json", "lat": lat, "lon": lng},
                headers={"User-Agent": "DHARA-Legal-Aid/1.0 (contact@dhara.app)"},
            )
            if r.status_code == 200:
                data = r.json()
                return data.get("display_name")
    except Exception as e:
        logger.warning(f"[reverse_geocode] failed: {e}")
    return None


# ─── LLM slot extraction ──────────────────────────────────────────────────────
def _make_extract_sys() -> str:
    today_str = _today().strftime("%d %B %Y")
    return f"""You are a legal intake assistant for Indian FIR complaints.
Extract structured information from an incident narrative.
Return ONLY valid JSON (no markdown, no explanation) with these exact fields:
{{
  "incident_date": null,
  "incident_time": null,
  "incident_place": null,
  "accused": null,
  "witnesses": null,
  "injury": null,
  "property_loss": null,
  "words_or_threats": null,
  "force_used": null,
  "theft_items": null,
  "stolen_phone_imei": null,
  "cyber_amount": null,
  "transaction_ids": null,
  "scammer_contact": null,
  "consumer_company": null,
  "consumer_order_id": null,
  "harassment_mode": null,
  "dv_duration": null,
  "dv_children": null,
  "posh_employer": null,
  "posh_role": null,
  "posh_icc": null,
  "incident_types": [],
  "description": ""
}}
Fill a field ONLY when the citizen clearly said it. Never guess: a null field is asked later.
theft_items: what was stolen, with value if given. cyber_amount: money lost, how it was paid, and the bank account or UPI ID it went from.
scammer_contact: phone, UPI ID, account or website of the fraudster.
posh_employer: employer name and workplace. posh_role: the job of the citizen AND of the harasser; null if only one is given.
harassment_mode: "Online only" / "In person only" / "Both online and in person" / null.
dv_duration: how long the violence has gone on. dv_children: "Yes, children are affected" / "No children involved" / null.
posh_icc: "Yes — ICC complaint filed" / "No ICC at my workplace" / null.
For incident_types use ONLY these exact strings (choose all that apply):
["theft","robbery","assault","harassment","sexual_harassment","stalking","cyber_fraud","domestic_violence","posh","consumer_fraud","murder","other"]
For injury/property_loss/force_used: "yes" / "no" / null (null = not clearly mentioned).
force_used is "yes" when someone was pushed, hit, threatened, shown a weapon or something was snatched from them by force.
DATES: Today's date is {today_str}. When no year is specified in the narrative, assume the current year {_today().year}.
If the narrative says 'today', set incident_date to today's date: {_today().isoformat()}.
If the narrative says 'yesterday', set incident_date to {(_today() - timedelta(days=1)).isoformat()} (yesterday).
"""  # noqa: E501


def _own_words(narrative: str, limit: int = 2000) -> str:
    text = narrative.strip()
    return text if len(text) <= limit else text[:limit].rsplit(None, 1)[0] + "..."


def _private(slots: Optional[dict]) -> PrivateDetails:
    slots = slots or {}
    return PrivateDetails(slots.get("informant_name"), slots.get("informant_address"), slots.get("informant_phone"))


def _real_answers(private: PrivateDetails, data: dict) -> dict:
    """The AI's answers with the person's details put back. An answer with a
    code we never gave is dropped, so that it is asked instead."""
    return {k: (None if unknown_code(v) else v) for k, v in private.restore(data).items()}


async def extract_slots_llm(narrative: str, llm_key: str, known: Optional[dict] = None) -> dict:
    """Extract slots from free narrative using Claude Haiku (cost-efficient)."""
    private = _private(known)
    try:
        chat = (
            LlmChat(
                api_key=llm_key,
                session_id=f"fir-extract-{uuid.uuid4()}",
                system_message=f"{_make_extract_sys()}{AI_NOTE}",
            )
            .with_model(*light_model())
            .with_params(max_tokens=1200)
        )
        result = await chat.send_message(UserMessage(text=f"NARRATIVE:\n{private.scrub(narrative)[:2000]}"))
        raw = (result or "").strip()
        # Strip possible markdown fences
        if raw.startswith("```"):
            raw = re.sub(r"^```[^\n]*\n?", "", raw)
            raw = re.sub(r"\n?```$", "", raw.strip())
        return _real_answers(private, json.loads(raw))
    except Exception as e:
        logger.warning(f"[extract_slots_llm] failed: {e}")
        return {
            "incident_date": None, "incident_time": None, "incident_place": None,
            "accused": None, "witnesses": None, "injury": None,
            "property_loss": None, "words_or_threats": None,
            "incident_types": [],  # empty so keyword classifier kicks in
            "description": narrative[:400],
        }


# ─── Correction extraction (DHARA-B012) ───────────────────────────────────────
def _make_correction_sys() -> str:
    today_str = _today().strftime("%d %B %Y")
    return f"""You are a correction-intake assistant for an Indian FIR complaint draft.
The citizen is correcting one or more previously given facts. Read their correction
instruction and return ONLY valid JSON (no markdown, no explanation) containing ONLY
the fields that should change — omit every field that is not explicitly mentioned.
Possible fields:
{{
  "informant_name": null,
  "informant_address": null,
  "informant_phone": null,
  "description": null,
  "witnesses": null,
  "theft_items": null,
  "stolen_phone_imei": null,
  "cyber_amount": null,
  "transaction_ids": null,
  "scammer_contact": null,
  "consumer_company": null,
  "consumer_order_id": null,
  "dv_duration": null,
  "posh_employer": null,
  "posh_role": null,
  "incident_date": null,
  "incident_time": null,
  "incident_place_text": null,
  "accused": null,
  "injury": null,
  "force_used": null,
  "property_loss": null
}}
For injury/force_used/property_loss use exactly the string "yes" or "no" — never any
other value — and only include the field if the citizen's correction clearly states it.
Today's date is {today_str}. Convert any date mentioned into YYYY-MM-DD format.
Do not invent or guess a value for a field the citizen did not mention.
Use "description" only if they want the account of what happened itself changed, and then return the full corrected account.
"""  # noqa: E501


async def extract_correction_llm(correction_text: str, llm_key: str, known: Optional[dict] = None) -> dict:
    """Extract ONLY the explicitly-corrected canonical fields from a free-text
    correction sentence. Never returns the raw sentence itself as a value."""
    private = _private(known)
    try:
        chat = (
            LlmChat(
                api_key=llm_key,
                session_id=f"fir-correct-{uuid.uuid4()}",
                system_message=f"{_make_correction_sys()}{AI_NOTE}",
            )
            .with_model(*light_model())
            .with_params(max_tokens=400)
        )
        result = await chat.send_message(UserMessage(text=private.scrub(correction_text)[:800]))
        raw = (result or "").strip()
        if raw.startswith("```"):
            raw = re.sub(r"^```[^\n]*\n?", "", raw)
            raw = re.sub(r"\n?```$", "", raw.strip())
        data = _real_answers(private, json.loads(raw))
        return {k: v for k, v in data.items() if v is not None and str(v).strip() != ""}
    except Exception as e:
        logger.warning(f"[extract_correction_llm] failed: {e}")
        return {}


# ─── Section suggestion with Citation Guard ───────────────────────────────────
async def suggest_sections(
    corpus_db, incident_types: list[str], slots: dict, language: str = "en"
) -> tuple[list[dict], list[dict]]:
    """
    Look up BNS sections from DB based on incident types (Citation Guard).
    Apply consistency check — drop sections that contradict user input.
    Returns (confirmed_sections, dropped_sections) where each dropped entry
    has {section_number, reason_dropped}.
    Headings are translated to `language` when a translation exists.
    """
    from corpus_db import lookup_section as db_lookup

    # Gather candidate section IDs
    candidates: set[str] = set()
    for t in incident_types:
        for sec_id in INCIDENT_SECTIONS.get(t, []):
            if t in _NEEDS_WORDS_FOR and sec_id in _NEEDS_WORDS and not _stated(slots, sec_id):
                continue
            candidates.add(sec_id)

    # ── Consistency check with reason tracking ────────────────────────────
    dropped_ids: list[dict] = []
    if _said_no(slots.get("injury")):
        for sec_id in _INJURY_REQUIRED & candidates:
            dropped_ids.append({"section_number": sec_id, "reason_dropped": "contradicts injury=none"})
        candidates -= _INJURY_REQUIRED
    if _said_no(slots.get("property_loss")):
        for sec_id in _PROPERTY_REQUIRED & candidates:
            dropped_ids.append({"section_number": sec_id, "reason_dropped": "contradicts property_loss=none"})
        candidates -= _PROPERTY_REQUIRED
    if _said_no(slots.get("force_used")):
        for sec_id in _FORCE_REQUIRED & candidates:
            dropped_ids.append({"section_number": sec_id, "reason_dropped": "contradicts force_used=none"})
        candidates -= _FORCE_REQUIRED

    confirmed: list[dict] = []
    for sec_id in sorted(candidates):
        try:
            doc = await db_lookup(corpus_db, sec_id, act_hint="Bharatiya Nyaya Sanhita")
            if doc and not doc.get("is_dead_law") and not doc.get("dead_warning"):
                raw_heading = doc.get("section_heading", "")
                confirmed.append({
                    "section_number": doc.get("section_number", sec_id),
                    "section_heading": _translate_bns_heading(
                        doc.get("section_number", sec_id), raw_heading, language
                    ),
                    "section_heading_en": raw_heading,   # always keep English for the draft
                    "act_name": doc.get("act_name", "Bharatiya Nyaya Sanhita, 2023"),
                    "judicial_flag": doc.get("judicial_flag"),
                })
        except Exception as exc:
            logger.warning(f"[suggest_sections] lookup {sec_id} failed: {exc}")

    return confirmed, dropped_ids


# ─── Draft generation ─────────────────────────────────────────────────────────
# B-115 fix: the old system message ("Be factual. Use exactly the
# information provided.") was too generic to stop a fabrication like writing
# "chain snatching" in the letter's Subject line/body for an incident the
# complainant described only as a phone being snatched — a plausible-
# sounding but invented crime detail the LLM was never given. Explicitly
# naming the failure mode (substituting a different, more "typical"-sounding
# object/crime label than what the complainant actually stated) is what
# makes the guard effective; a generic "be factual" leaves room for an LLM
# to treat a crime-category word as a paraphrase rather than a fact.
_DRAFT_SYS = """You are a legal draft writer for Indian citizens.
Generate a first-person FIR complaint letter as required for Section 173(1) BNSS filing.
Be factual. Use exactly the information provided. Output ONLY the letter text, no markdown.
B-113: this letter goes to the police over the complainant's signature. NEVER
add facts, events, claims or dramatic colour the complainant did not state —
no invented sequence of events ("before I could raise an alarm"), no assumed
manner ("forcibly") and no claims about available evidence (GPS, CCTV,
recordings) unless the details provided say so explicitly.
NEVER invent or substitute a different crime detail, object, or label than what is explicitly stated in the facts given to you — for example, if the complainant's own words describe a phone being snatched, the letter must say a phone (never "chain", "jewellery", "necklace", or any other object not stated). Do not "upgrade" or embellish the incident with a more serious or more typical-sounding variant. If a detail is not stated, write "Not provided" or omit it — never fill the gap with a guess."""

# A letter in two languages is long, and the model's own thinking counts too.
_DRAFT_MAX_TOKENS = 8192
_DRAFT_TIMEOUT_S = 60

# B-101: suggested BNS sections in a FIR draft come from suggest_sections()'s
# lookup against db.legal_sections (existence + dead-law/judicial-flag check
# only) — a different, separate mechanism from the /advocate/cross-reference
# endpoint's IPC<->BNS correspondence-approval gate ("Citation Guard"), which
# guards against a specific translation table audited to contain errors.
# These suggestions are not run through that gate, so the disclaimer must say
# so explicitly rather than let a citizen read a printed BNS number as
# equivalent to a verified citation. Kept as one shared string so the LLM
# prompt template and the offline fallback template never drift out of sync
# with each other (previously the fallback omitted any such caveat at all).
_BNS_SECTION_DISCLAIMER = (
    "The BNS sections named above are suggestions only. They are indicative "
    "and have not been separately verified. The investigating officer decides the final sections."
)


def _shown_types(incident_types: Optional[list[str]], sections: list[dict]) -> list[str]:
    """The incident types that a suggested section still supports. Only these
    are named to the person (DHARA-B010/B011): once 309 is dropped because
    they said "no force", "robbery" must not appear anywhere."""
    confirmed = {s.get("section_number") for s in sections or []}
    return [
        t for t in incident_types or [] if t != "other"
        and (not INCIDENT_SECTIONS.get(t) or (set(INCIDENT_SECTIONS[t]) & confirmed))
    ]


def _subject_facts(slots: dict) -> tuple[Optional[str], Optional[str]]:
    """The place and date for the Subject line, in the person's own words."""
    place = _place_text({**slots, "incident_gps_address": None}) or _place_text(slots)
    date = str(slots.get("incident_date") or "").strip()
    return (_short_text(place) if place else None), (date or None)


def _letter_subject(slots: dict, types: list[str]) -> str:
    """"Complaint of theft at <place> on <date>", from what the person said and
    checked on the summary screen. A fact they did not give is left out. With
    no known type, their own words are used instead (_subject_line)."""
    if not types:
        return _subject_line(slots.get("description"))
    subject = "Complaint of " + " and ".join(type_name(t, "en") for t in types)
    place, date = _subject_facts(slots)
    if place:
        first = place.split()[0].lower()
        joins = first in ("at", "in", "on", "near", "outside", "inside", "behind", "opposite",
                          "between", "from", "my", "our", "online")
        subject += f", {place}" if joins else f" at {place}"
    if date:
        subject += f" on {date}" if date[0].isdigit() else f", {date}"
    return subject


def _subject_line(desc: Optional[str]) -> str:
    """B-115 fix: the letter's Subject line used to be written freely by the
    LLM from the facts given to it (same fabrication risk as the body — see
    _DRAFT_SYS above). Since the Subject line's only job is to restate what
    the complainant already said, there is no reason to let a model write it
    at all: build it deterministically, straight from the complainant's own
    description text (truncated, never reworded), and hand it to the prompt
    as a fixed line the model must reproduce verbatim. Shared with
    _fallback_draft() so the LLM and offline-fallback letters can never
    disagree on this line."""
    return f"Complaint regarding {_short_text(desc or 'Details to be provided at the time of statement')}"


def _short_text(text: str) -> str:
    d = " ".join(text.split())
    if len(d) > 80:  # cut between words, never in the middle of one
        d = (d[:80].rsplit(" ", 1)[0] or d[:80]).rstrip(" ,.;:-") + "..."
    return d


def _detail_lines(slots: dict) -> str:
    """Every collected answer as 'Label: value' lines, for the letter."""
    return "\n".join(
        f"{names['en']}: {value}" for slot, _icon, names in DETAILS
        if (value := detail_value(slots, slot))
    )


async def generate_draft(
    slots: dict,
    sections: list[dict],
    evidence_files: list[dict],
    language: str,
    language_name: str,
    llm_key: str,
    incident_types: Optional[list[str]] = None,
) -> str:
    """Generate bilingual FIR complaint letter using Claude Sonnet."""
    types = _shown_types(incident_types, sections)
    sec_text = "\n".join(
        f"• BNS Section {s['section_number']}: {s.get('section_heading_en') or s['section_heading']}" for s in sections
    ) or "• To be determined by the investigating officer"
    ev_text = "\n".join(
        f"• Exhibit {i+1}: {e.get('filename', 'File')}" +
        (f" — {e.get('caption')}" if e.get('caption') else f" ({e.get('file_type', 'document')})")
        for i, e in enumerate(evidence_files)
    ) or "None attached at this stage"
    date_str = _today().strftime("%d %B %Y")

    heads = _translated_heads(slots, types, language)
    lang_line = (
        f"Then repeat the ENTIRE letter in {language_name}, "
        f"preceded by: --- {language_name.upper()} TRANSLATION ---\n"
        f"Translate every line of it, also the headings. "
        f"{_WRITER_UNKNOWN if language in ('hi', 'mr') else _NO_BOTH_FORMS}"
        if language not in ("en", "english") else ""
    )
    if heads:
        lang_line += (
            "\nIn the translation, copy these lines EXACTLY. The first four open the letter, "
            "in this order; the last one is the signature line:\n" + "\n".join(heads)
        )

    # B-113 (21 Nov retest): the letter claimed "the precise GPS coordinates
    # of the incident location are available" when none were captured. State
    # the GPS truth explicitly in the prompt, both ways, so the model cannot
    # guess it from the presence of a 'Place of incident' line.
    gps = slots.get("incident_gps") or {}
    has_real_gps = isinstance(gps, dict) and "lat" in gps and "lng" in gps
    gps_line = (
        f"GPS coordinates of the incident location: {gps['lat']}, {gps['lng']} (captured in-app)"
        if has_real_gps
        else "GPS coordinates: NOT captured. Do NOT mention GPS or precise coordinates anywhere in the letter."
    )

    # _place_text() leaves out off-topic answers as a final safety net.
    place_display = _place_text(slots) or "To be provided at the time of statement recording"

    # B-115: the Subject line is built here from the complainant's own
    # answers, never left to the model to compose.
    subject_line = _letter_subject(slots, types)

    private = _private(slots)
    if has_real_gps:
        gps_line = gps_line.replace(f"{gps['lat']}, {gps['lng']}", private.hide("LOCATION", f"{gps['lat']}, {gps['lng']}"))
    prompt = f"""Generate a formal FIR complaint letter with the following details:

Complainant name: {private.name or 'Not provided'}
Complainant address: {private.address or 'Not provided'}
Contact number: {private.phone or 'Not provided'}
Date of incident: {slots.get('incident_date') or 'Not specified'}
Time of incident: {_plain_time(slots.get('incident_time')) or 'Not specified'}
Place of incident: {place_display}
{gps_line}
Incident description: {slots.get('description') or 'Not provided'}
{_detail_lines(slots)}

Applicable BNS sections (suggested):
{sec_text}

Evidence attached:
{ev_text}

Date of report: {date_str}

Write the letter in English, addressed to "The Station House Officer". Under it write exactly "Police Station: ____________" so the complainant can fill it in by hand.
Include EVERY detail listed above. Do not leave any of them out.
Write in first person throughout.
Close the letter with a request to register the FIR and to give a free copy of it under Section 173(2) BNSS. Then write "Yours faithfully,", a line for the signature ("Signature: ____________"), the complainant's name and the contact number.
IMPORTANT: The letter's Subject line must read EXACTLY (verbatim, do not reword, embellish, or substitute any object/crime term in it): "Subject: {subject_line}"
IMPORTANT: {AI_NOTE if private else 'Write nothing that is not given above.'}
IMPORTANT: NEVER use [bracket placeholders] in the letter. If a detail is missing or not provided, write "Not provided" or omit the sentence entirely. Do not leave any square bracket text in the output.
IMPORTANT: If Injury or Force or threat used above are stated as "no", explicitly state that none occurred (e.g. "No injuries were sustained," "No force or weapon was used"). Never imply force, a weapon, or an injury happened unless the corresponding field above says "yes".
IMPORTANT: Say each fact once. Do not write the same thing in two sentences, such as "no injuries were sustained" and "nobody was hurt".
IMPORTANT: Name the BNS sections in one sentence only, as: "Suggested section(s): ... The investigating officer decides the final sections." Never ask for the FIR to be registered under a particular section, and do not explain in the letter that you are not asking.
IMPORTANT: The incident description may be in another language. Translate its words by their exact meaning, and make both halves of the letter say the same thing. Keep whose things they were ("my phone", "my bag"). The English half is all in English, also the names of the sections. In Tamil, "பை" is a bag; a pocket is "சட்டைப்பை" or "பாக்கெட்".
IMPORTANT: Do not write what the complainant was doing or that they were present, unless the incident description says so. If it says that nobody was hurt or no force was used, keep that meaning and do not narrow it to the complainant.
IMPORTANT: State ONLY what the details above say. NEVER invent facts, sequence of events, or the complainant's reactions (do not add phrases like "before I could raise adequate alarm" or "forcibly took" unless those words come from the incident description itself). Mention GPS or coordinates ONLY if the GPS line above says they were captured.
{lang_line}

End the letter (after both languages if bilingual) with EXACTLY this disclaimer block:
---
\u26a0\ufe0f CITIZEN DRAFT \u2014 NOT A REGISTERED FIR
Present this document at the nearest police station for official registration under Section 173(1) BNSS.
{_BNS_SECTION_DISCLAIMER}
FREE LEGAL AID: NALSA 15100 | Women Helpline 181 | Cybercrime 1930 | Police 112"""

    try:
        chat = (
            LlmChat(
                api_key=llm_key,
                session_id=f"fir-draft-{uuid.uuid4()}",
                system_message=_DRAFT_SYS,
            )
            .with_model(*main_model())
            .with_params(max_tokens=_DRAFT_MAX_TOKENS)
        )
        letter = (await asyncio.wait_for(
            chat.send_message(UserMessage(text=private.scrub(prompt))), _DRAFT_TIMEOUT_S) or "").strip()
        letter = private.restore(letter)
        missing = _missing_from_letter(letter, slots, subject_line, language, language_name, heads)
        if missing:
            raise ValueError(f"incomplete letter, missing: {', '.join(missing)}")
        return letter
    except Exception as e:
        logger.error(f"[generate_draft] LLM failed: {type(e).__name__}: {e}")
        letter = _fallback_draft(slots, sec_text, ev_text, date_str, place_display, types)
        if language in FALLBACK_LETTER:
            letter += (
                f"\n\n--- {language_name.upper()} TRANSLATION ---\n\n"
                + _fallback_translation(slots, sections, evidence_files, language, types)
            )
        return letter


def _missing_from_letter(
    letter: str, slots: dict, subject_line: str, language: str, language_name: str,
    heads: Optional[list[str]] = None,
) -> list[str]:
    """What a written letter must have before a person signs it. A letter that
    was cut off half way, or lost a key detail, is replaced by the fixed one."""
    must_have = {
        "subject": subject_line,
        "name": slots.get("informant_name"),
        "phone": slots.get("informant_phone"),
        "address": slots.get("informant_address"),
        "closing note": "NALSA 15100",
    }
    if language not in ("en", "english"):
        must_have["translation"] = f"--- {language_name.upper()} TRANSLATION ---"
    must_have.update({f"translated heading {i}": line for i, line in enumerate(heads or [], 1)})
    text = " ".join(letter.split())
    missing = [what for what, part in must_have.items() if part and " ".join(str(part).split()) not in text]
    if unknown_code(text):
        missing.append("a detail the AI left as a code")
    # The translated half needs the person's name and number too.
    half = text.partition(f"--- {language_name.upper()} TRANSLATION ---")[2]
    if half:
        missing += [f"{what} in the translation" for what in ("name", "phone")
                    if must_have[what] and " ".join(str(must_have[what]).split()) not in half]
    # Their own story may show it, and then it is not a guess.
    if _GENDER_GUESSED.search(text) and not _GENDER_GUESSED.search(slots.get("description") or ""):
        missing.append("neutral wording for the writer")
    if _SAME_WORD_TWICE.search(text):
        missing.append("natural wording")
    return missing


# Nobody asked whether the writer is a man or a woman, and Hindi and Marathi
# verbs show it. "रहा/रही हूँ" is right; "रहा हूँ" alone is a guess.
_WRITER_UNKNOWN = (
    "We do not know if the writer is a man or a woman: never guess it. Where the language shows it, "
    "write both forms, as in \"चाहता/चाहती हूँ\" or \"इच्छितो/इच्छिते\"."
)
_NO_BOTH_FORMS = "Use one natural first-person form; never write two forms of a word joined by a slash."
_SAME_WORD_TWICE = re.compile(r"(?<![^\s])([^\s/]{3,})/\1(?![^\s.,;।])")


def _plain_time(value: Optional[str]) -> Optional[str]:
    """"19:00" or "19:00:00" as "7:00 PM". Anything else stays as the person said it."""
    m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?", str(value or "").strip())
    if not m:
        return value
    hour = int(m[1])
    return f"{hour % 12 or 12}:{m[2]} {'PM' if hour >= 12 else 'AM'}"


_GENDER_GUESSED = re.compile(
    r"(?<!/)(?:रहा|रही|चाहता|चाहती|करता|करती) हूँ|(?<![/\u0900-\u097f])(?:इच्छितो|इच्छिते|करतो|आलो|गेलो|होतो)(?![/\u0900-\u097f])"
)


def _translated_heads(slots: dict, types: list[str], lang: str) -> list[str]:
    """The fixed lines of the translated letter, for the languages we have."""
    t = FALLBACK_LETTER.get(lang)
    if not t:
        return []
    return [
        t["to"], t["officer"], f"{t['station']}: ____________",
        f"{t['subject']}: {_translated_subject(slots, types, lang)}", f"{t['signature']}: ____________",
    ]


def _translated_subject(slots: dict, types: Optional[list[str]], lang: str) -> str:
    desc = slots.get("description") or label("place_later", lang)
    return ", ".join(filter(None, [
        *(type_name(x, lang) for x in types), *_subject_facts(slots),
    ])) if types else _short_text(desc)


def _fallback_draft(
    slots: dict, sec_text: str, ev_text: str, date_str: str, loc: str, types: Optional[list[str]] = None,
) -> str:
    name = slots.get('informant_name') or 'Complainant'
    address = slots.get('informant_address') or 'Address not provided'
    phone = slots.get('informant_phone') or 'Not provided'
    inc_date = slots.get('incident_date') or 'Date not provided'
    inc_time = slots.get('incident_time') or 'Time not provided'
    desc = slots.get('description') or 'Details to be provided at the time of statement'
    details = _detail_lines(slots)
    details_block = f"\nDetails:\n{details}\n" if details else ""
    return f"""To,
The Station House Officer,
Police Station: ____________

Subject: {_letter_subject(slots, types or [])}

Sir/Madam,

I, {name}, wish to register the following complaint.

Address: {address}
Contact: {phone}

Date of incident: {inc_date}
Time of incident: {inc_time}
Place of incident: {loc}

What happened:

{desc}
{details_block}
Evidence attached:
{ev_text}

Applicable BNS sections (suggested):
{sec_text}

I request you to register an FIR, take appropriate legal action, and give me a free copy of the FIR under Section 173(2) BNSS.

Yours faithfully,

Signature: ____________
{name}
Contact: {phone}
Date: {date_str}

---
\u26a0\ufe0f CITIZEN DRAFT \u2014 NOT A REGISTERED FIR
Present at the police station for registration under Section 173(1) BNSS.
{_BNS_SECTION_DISCLAIMER}
FREE LEGAL AID: NALSA 15100 | Women Helpline 181 | Cybercrime 1930 | Police 112"""


def _fallback_translation(
    slots: dict, sections: list[dict], evidence_files: list[dict], lang: str, types: Optional[list[str]] = None,
) -> str:
    """The backup letter in the person's language. The fixed wording is
    translated; their own words are kept exactly as they gave them."""
    t = FALLBACK_LETTER[lang]
    missing = t["not_given"]
    name = slots.get("informant_name") or missing
    phone = slots.get("informant_phone") or missing
    desc = slots.get("description") or label("place_later", lang)
    subject = _translated_subject(slots, types, lang)
    facts = [
        (t["date_of"], slots.get("incident_date") or missing),
        (t["time_of"], slots.get("incident_time") or missing),
        (t["place_of"], _place_text(slots) or label("place_later", lang)),
    ]
    for slot, _icon, names in DETAILS:
        value = detail_value(slots, slot)
        if value:
            yes_no = {"yes": "yes", "no": "no"}.get(value.strip().lower())
            facts.append((names.get(lang) or names["en"], label(yes_no, lang) if yes_no else value))
    files = [
        f"• {i}. {e.get('filename') or 'File'}" + (f" — {e['caption']}" if e.get("caption") else "")
        for i, e in enumerate(evidence_files or [], 1)
    ] or [f"• {t['no_files']}"]
    laws = [
        f"• BNS {s['section_number']}: {_translate_bns_heading(s['section_number'], s['section_heading'], lang)}"
        for s in sections or []
    ] or [f"• {t['officer_decides']}"]
    return "\n".join([
        t["to"], t["officer"], f"{t['station']}: ____________", "",
        f"{t['subject']}: {subject}", "",
        t["sir"], "",
        t["intro"], "",
        f"{t['name']}: {name}",
        f"{label('address', lang)}: {slots.get('informant_address') or missing}",
        f"{label('phone', lang)}: {phone}", "",
        f"{label('story', lang)}:", "", desc, "",
        *[f"{k}: {v}" for k, v in facts], "",
        f"{label('files', lang)}:", *files, "",
        f"{label('sections', lang)}:", *laws, label("sections_note", lang), "",
        t["request"], "",
        t["faithfully"], "",
        f"{t['signature']}: ____________", name, f"{t['date']}: {_today().strftime('%d/%m/%Y')}", "",
        t["draft_note"],
    ])


# ─── Summary builder ──────────────────────────────────────────────────────────
def _build_summary(
    slots: dict, sections: list[dict], incident_types: list[str], language: str = "en",
    evidence_files: Optional[list] = None, from_profile: Optional[list] = None,
) -> str:
    """Everything the person told us, on one screen, to check before the letter."""
    def tr(text: str) -> str:
        # fir_texts has hi/mr/ta. The other app languages come from backend/lang.
        # Only our own words go through here, never what the person wrote.
        return text if language in ("en", "hi", "mr", "ta") else say(text, language)

    def _reply(value: str) -> str:
        return tr(tr_reply(value, language)) if value in REPLIES else str(value)

    def lab(key: str) -> str:
        # "Type" alone also reads as "type something" in the word lists.
        if key == "type" and tr("Incident type") != "Incident type":
            return tr("Incident type")
        return tr(label(key, language))

    lines: list[str] = []
    when = ", ".join(str(slots[k]) for k in ("incident_date", "incident_time") if slots.get(k))
    if when:
        lines.append(f"\U0001f4c5 {lab('when')}: {when}")
    place = _place_text(slots)
    if place:
        lines.append(f"\U0001f4cd {lab('where')}: {place[:250]}")
    elif slots.get("incident_gps_address") or slots.get("incident_place_text"):
        lines.append(f"\U0001f4cd {lab('where')}: {lab('place_later')}")
    shown_types = _shown_types(incident_types, sections)
    if shown_types:
        names = ", ".join(tr(type_name(t, language)) for t in shown_types)
        lines.append(f"\u2696\ufe0f {lab('type')}: {names[:1].upper() + names[1:]}")
    story = " ".join(str(slots.get("description") or "").split())
    if story:
        if len(story) > 500:
            story = story[:500].rsplit(" ", 1)[0] + "..."
        lines.append(f"\U0001f4ac {lab('story')}: {story}")
    # B-75: the summary used to omit what was actually stolen ("Stolen items").
    # It now lists every answer, from the same table the letter uses.
    for slot, icon, names_by_lang in DETAILS:
        value = detail_value(slots, slot)
        if not value:
            continue
        if value in ("yes", "no"):
            value = lab(value)
        name = tr(names_by_lang.get(language) or names_by_lang["en"])
        lines.append(f"{icon} {name}: {_reply(value)[:200]}")
    if evidence_files:
        lines.append(f"\U0001f4ce {lab('files')}: {len(evidence_files)}")
    for slot, key in (("informant_name", "you"), ("informant_phone", "phone"), ("informant_address", "address")):
        if slots.get(slot):
            note = f" ({lab('from_profile')})" if slot in (from_profile or []) else ""
            lines.append(f"\U0001f4dd {lab(key)}: {slots[slot]}{note}")
    if sections:
        sec_list = "\n".join(f"• BNS {s['section_number']}: {s['section_heading']}" for s in sections[:6])
        lines.append(f"\n\U0001f4cb {lab('sections')}:\n{sec_list}\n{lab('sections_note')}")
    return "\n".join(lines) or "Summary not available"


# ─── Session creation ─────────────────────────────────────────────────────────
async def create_session(
    db,
    user_id: str,
    language: str,
    session_location_start: Optional[dict] = None,
    incident_type: Optional[str] = None,
    user: Optional[dict] = None,
) -> dict:
    """Create a fresh, blank FIR session. No carryover from any previous session.

    The signed-in person's own name and mobile number come from their profile,
    so they are not asked for something DHARA already has. The summary shows
    where they came from and both can be changed there."""
    sid = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    blank_slots = {
        "incident_date": None, "incident_time": None,
        "incident_place_text": None, "incident_gps": None, "incident_gps_address": None,
        "description": None, "accused": None, "witnesses": None, "witnesses_detail": None,
        "injury": None, "property_loss": None, "words_or_threats": None,
        "theft_items": None, "cyber_amount": None, "assault_mlc": None, "harassment_mode": None,
        "force_used": None, "stolen_phone_imei": None, "sim_blocked": None,
        "incident_place_detail": None, "transaction_ids": None, "scammer_contact": None,
        "date_confirmed": None,
        "informant_name": None, "informant_address": None, "informant_phone": None,
        # New module-specific slots
        "dv_duration": None, "dv_children": None,
        "posh_employer": None, "posh_role": None, "posh_icc": None,
        "consumer_company": None, "consumer_order_id": None,
    }
    from_profile: list[str] = []
    if user and not user.get("is_guest"):
        name = str(user.get("name") or "").strip()
        phone = str(user.get("phone") or "").strip()
        if len(name) >= 2 and "@" not in name:
            blank_slots["informant_name"] = name
            from_profile.append("informant_name")
        if phone and _is_valid_phone(phone):
            blank_slots["informant_phone"] = phone
            from_profile.append("informant_phone")
    # Pre-seed incident type if user selected a module
    pre_seeded_types: list[str] = []
    if incident_type and incident_type not in ("other", "Other", ""):
        # Map frontend module keys to engine incident type strings
        _type_map = {
            "cybercrime": "cyber_fraud",
            "cyber_fraud": "cyber_fraud",
            "domestic_violence": "domestic_violence",
            "theft": "theft",
            "posh": "posh",
            "consumer_fraud": "consumer_fraud",
        }
        mapped = _type_map.get(incident_type.lower(), incident_type.lower())
        pre_seeded_types = [mapped]

    doc = {
        "session_id": sid,
        "user_id": user_id,
        "language": language,
        "status": "active",
        "stage": STAGE_SAFETY_GATE,
        "pending_probes": [],
        "current_probe": None,
        "probe_max_total": 0,  # B-75: highest "Q X/Y" total ever shown this session
        "session_location_start": session_location_start,
        "session_location_end": None,
        "incident_types": pre_seeded_types,
        "picked_types": pre_seeded_types,  # what the person chose; the story only adds to it
        "from_profile": from_profile,
        "narrative_turns": [],
        "slots": blank_slots,
        "evidence_files": [],
        "suggested_sections": [],
        "dropped_sections": [],
        "safety_flags": [],
        "parked_questions": [],        # v3.1: off-topic user responses parked here
        "date_conflict_msg": None,     # v3.1: set when contradiction detected
        "relative_date_display": None, # v3.3: absolute date computed from relative
        "phone_retry_done": False,     # v3.1: one phone retry flag
        "probe_history": [],           # v3.3: [{probe, slot, value}] for back navigation
        "draft": None,
        "created_at": now,
        "updated_at": now,
    }
    await db.fir_sessions.insert_one(doc)

    # Build welcome message — module-specific if pre-selected, generic otherwise
    safe_q = _tm("safe_prompt", language)
    if pre_seeded_types:
        module_key = incident_type.lower() if incident_type else ""
        lang_msg = _MODULE_WELCOME.get(module_key, {}).get(language) or \
                   _MODULE_WELCOME.get(module_key, {}).get("en", "")
        if lang_msg:
            bot_message = f"{lang_msg}\n\n🔒 {safe_q}"
        else:
            bot_message = (
                f"{_tm('hello', language)}\n\n{safe_q}"
            )
    else:
        bot_message = (
            f"{_tm('hello', language)}\n\n{safe_q}"
        )

    return {
        "session_id": sid,
        "stage": STAGE_SAFETY_GATE,
        "bot_message": bot_message,
        "input_type": INPUT_QUICK_REPLY,
        "quick_replies": [_tm("safe_yes", language), _tm("safe_no", language)],
        "quick_actions": ["continue_safe", "not_safe"],
        "safety_flags": [],
        "completed": False,
    }


def localise_response(resp: dict, language: str) -> dict:
    """Put the tappable answers in the person's language, and tell the app
    that the place question can also be answered with "Use my location". An
    app that does not know gps_option simply shows the text box."""
    if resp.get("quick_replies"):
        resp["quick_replies"] = [tr_reply(q, language) for q in resp["quick_replies"]]
    if resp.get("skip_label"):
        resp["skip_label"] = tr_reply(resp["skip_label"], language)
    for n in resp.get("emergency_numbers") or []:
        n["label"] = HELPLINES.get(n["number"], {}).get(language) or n["label"]
    if resp.get("probe_key") == "probe_place_text":
        resp["gps_option"] = True
    return resp


def _with(pending: list[str], *probes: str) -> list[str]:
    """Put follow-up questions next, without ever queueing one twice."""
    return list(dict.fromkeys([*probes, *pending]))


# ─── Main turn processor ──────────────────────────────────────────────────────
async def process_turn(
    db,
    corpus_db,
    session_id: str,
    user_message: Optional[str],
    gps: Optional[dict],
    action: Optional[str],
    llm_key: str,
) -> dict:
    """Process one conversation turn. Returns the next bot response dict."""
    now = datetime.now(timezone.utc).isoformat()
    session = await db.fir_sessions.find_one({"session_id": session_id})
    if not session:
        return {"error": "Session not found"}

    language: str = session.get("language", "en")
    lang_map = {
        "en": "English", "hi": "Hindi", "ta": "Tamil",
        "mr": "Marathi", "te": "Telugu", "kn": "Kannada",
    }
    language_name = lang_map.get(language, "English")

    stage: str = session.get("stage", STAGE_SAFETY_GATE)
    slots: dict = dict(session.get("slots", {}))
    pending_probes: list[str] = list(session.get("pending_probes", []))
    current_probe: Optional[str] = session.get("current_probe")
    incident_types: list[str] = list(session.get("incident_types", []))

    # A tapped answer arrives in the person's language; store it in English.
    said = user_message
    if stage == STAGE_PROBE and user_message:
        asked = PROBE_Q.get(current_probe, {})
        user_message = reply_to_english(user_message, asked.get("quick_replies", []))
        skip_text = asked.get("skip_label")
        if skip_text and reply_to_english(user_message, [skip_text]) == skip_text:
            # The skip button's own words are not an answer to store.
            user_message, action = None, "skip"

    # Log user turn to conversation history.
    # B-108 fix: 'continue_safe', 'not_safe' and 'resume' are internal
    # continuation signals the client posts automatically (emergency-overlay
    # "Continue"/"Exit" taps and the silent re-ask on app reopen) -- the live
    # chat UI (sendTurn() in fir-draft/index.tsx) never shows a user bubble
    # for any of them either. Logging them as raw "[continue_safe]" /
    # "[not_safe]" / "[resume]" tokens had no effect live, but leaked into
    # view the moment a session was resumed and its narrative_turns were
    # replayed verbatim as chat bubbles. 'skip' DOES show a bubble live (the
    # current probe's own skip_label, e.g. "No witnesses"), so log that same
    # friendly text here instead of the raw "[skip]" token, so a resumed
    # session's history matches what the citizen actually saw.
    _SILENT_ACTIONS = {"continue_safe", "not_safe", "resume"}
    if user_message or gps or (action and action not in _SILENT_ACTIONS):
        if user_message:
            msg_log = said
        elif gps:
            msg_log = "📍 Shared GPS location"
        elif action == "skip":
            msg_log = tr_reply(PROBE_Q.get(current_probe, {}).get("skip_label") or "Skip", language)
        else:
            msg_log = action
        await db.fir_sessions.update_one(
            {"session_id": session_id},
            {"$push": {"narrative_turns": {"role": "user", "message": msg_log, "timestamp": now}},
             "$set": {"updated_at": now}},
        )

    resp = await _dispatch(
        db, corpus_db, session, stage, slots, pending_probes, current_probe,
        incident_types, user_message, gps, action, llm_key, language, language_name, now,
    )

    localise_response(resp, language)

    # Log bot response to conversation history
    # A "resume" only shows the last question again, so it is not a new turn.
    if resp.get("bot_message") and action != "resume":
        await db.fir_sessions.update_one(
            {"session_id": session_id},
            {"$push": {"narrative_turns": {
                "role": "bot", "message": resp["bot_message"], "timestamp": now,
            }}},
        )
    return resp


async def _dispatch(
    db, corpus_db, session, stage, slots, pending_probes, current_probe,
    incident_types, user_message, gps, action, llm_key, language, language_name, now,
) -> dict:
    sid: str = session["session_id"]

    # ── Safety Gate ───────────────────────────────────────────────────────────
    if stage == STAGE_SAFETY_GATE:
        if action == "resume":
            # Reopening the app is not an answer to "are you safe?". Ask again.
            return {
                "session_id": sid, "stage": STAGE_SAFETY_GATE,
                "bot_message": _tm("safe_prompt", language),
                "input_type": INPUT_QUICK_REPLY,
                "quick_replies": [_tm("safe_yes", language), _tm("safe_no", language)],
                "quick_actions": ["continue_safe", "not_safe"], "completed": False,
            }
        sf = _detect_safety_flags(user_message or "")
        # Use boolean flag: action=="not_safe" is the authoritative signal
        # (frontend sends this when "No, I need help" button is tapped)
        not_safe = (
            action == "not_safe"
            or _is_label(user_message, "safe_no") or _is_label(user_message, "exit_now")
            or (action != "continue_safe" and _is_negative(user_message or ""))
            or (user_message or "").lower().strip() in [
                "no", "not safe", "in danger", "help me",
                "no i need help", "no, i need help",
            ]
        )
        if not_safe:
            # Pause session so it appears in "Continue your reports"
            await db.fir_sessions.update_one(
                {"session_id": sid},
                {"$set": {"status": "paused", "safety_flags": sf, "updated_at": now}},
            )
            return {
                "session_id": sid, "stage": STAGE_SAFETY_GATE,
                "bot_message": _tm("not_safe_msg", language),
                "input_type": INPUT_QUICK_REPLY,
                "quick_replies": [_tm("safe_continue", language), _tm("exit_now", language)],
                "quick_actions": ["continue_safe", "exit"],
                "show_emergency": True,
                "emergency_numbers": [
                    {"label": "Police / Emergency", "number": "112"},
                    {"label": "Women Helpline", "number": "181"},
                    {"label": "Ambulance", "number": "108"},
                    {"label": "NALSA Legal Aid", "number": "15100"},
                ],
                "safety_flags": sf, "completed": False,
            }

        lines = [_tm("trust_msg", language)]
        if "POCSO" in sf:
            lines.append(_tm("pocso_alert", language))
        elif sf:
            lines.append(_tm("dv_alert", language))
        lines.append(_tm("what_happened", language))
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {"stage": STAGE_FREE_NARRATIVE, "status": "active", "safety_flags": sf, "updated_at": now}},
        )
        return {
            "session_id": sid, "stage": STAGE_FREE_NARRATIVE,
            "bot_message": "\n".join(lines),
            "input_type": INPUT_VOICE_TEXT, "quick_replies": [],
            "safety_flags": sf, "completed": False,
        }

    # ── Free Narrative ────────────────────────────────────────────────────────
    elif stage == STAGE_FREE_NARRATIVE:
        narrative = (user_message or "").strip()
        if action == "resume":
            held = session.get("held_narrative")
            return {
                "session_id": sid, "stage": STAGE_FREE_NARRATIVE,
                "bot_message": _tm("emergency_danger" if held else "what_happened", language),
                "input_type": INPUT_QUICK_REPLY if held else INPUT_VOICE_TEXT,
                "quick_replies": [_tm("safe_continue_short", language)] if held else [],
                "quick_actions": ["continue_safe"] if held else [], "completed": False,
            }

        # ── v3.3: Handle safety gate "I'm safe now" continuation ───────────
        # The button's own text used to be saved as the story when the app did
        # not recognise it, so match it in every language here.
        now_safe = (action == "continue_safe" or _is_label(narrative, "safe_continue")
                    or _is_label(narrative, "safe_continue_short"))
        held = session.get("held_narrative")
        if now_safe and held:
            # They already told the story once. Carry on with it.
            narrative = held
            await db.fir_sessions.update_one(
                {"session_id": sid},
                {"$set": {"status": "active", "held_narrative": None, "updated_at": now}},
            )
        elif now_safe:
            await db.fir_sessions.update_one(
                {"session_id": sid},
                {"$set": {"stage": STAGE_FREE_NARRATIVE, "status": "active", "updated_at": now}},
            )
            return {
                "session_id": sid, "stage": STAGE_FREE_NARRATIVE,
                "bot_message": _tm("safe_now_continue", language),
                "input_type": INPUT_VOICE_TEXT, "quick_replies": [], "completed": False,
            }

        if len(narrative) < 20:
            return {
                "session_id": sid, "stage": STAGE_FREE_NARRATIVE,
                "bot_message": _tm("more_detail", language),
                "input_type": INPUT_VOICE_TEXT, "quick_replies": [], "completed": False,
            }

        # ── v3.3: Immediate danger detection (EMERGENCY) ────────────────────
        if not now_safe and _detect_immediate_danger(narrative):
            await db.fir_sessions.update_one(
                {"session_id": sid},
                {"$set": {"status": "paused", "held_narrative": narrative, "updated_at": now}},
            )
            return {
                "session_id": sid, "stage": STAGE_FREE_NARRATIVE,
                "bot_message": _tm("emergency_danger", language),
                "input_type": INPUT_QUICK_REPLY,
                "quick_replies": [_tm("safe_continue_short", language)],
                "quick_actions": ["continue_safe"],
                "show_emergency": True,
                "action": "EMERGENCY",
                "emergency_numbers": [
                    {"label": "Emergency", "number": "112"},
                    {"label": "Women Helpline", "number": "181"},
                    {"label": "Ambulance", "number": "108"},
                ],
                "completed": False,
            }

        extracted = await extract_slots_llm(narrative, llm_key, slots)
        # The complaint tells the story in the person's own words. The AI's
        # shorter version lost small things ("my phone" became "a phone").
        extracted["description"] = _own_words(narrative)

        # ── FIX 8: Keyword fallback + merge for incident_types ──────────────
        raw_types = extracted.get("incident_types") or []
        kw_types = _keyword_classify(narrative)
        if not raw_types or raw_types == ["other"]:
            # LLM gave nothing useful — use keyword results
            raw_types = kw_types
        else:
            # LLM gave results — merge with keyword to catch what LLM missed
            # DHARA-P0-1: only strong (non-generic) keywords may add a type
            kw_strong = _keyword_classify(narrative, strong_only=True)
            merged = list(dict.fromkeys(raw_types + [t for t in kw_strong if t != "other"]))
            raw_types = merged if merged else raw_types
        # What the person picked comes first; the story only adds to it.
        picked = list(session.get("picked_types") or [])
        if set(picked) & _ONLINE_TYPES and not _mentions_phone(extracted.get("theft_items")):
            # Money lost online is often read as "theft" too, which would ask
            # an online-fraud victim what was stolen and whether force was used.
            raw_types = [t for t in raw_types if t != "theft"]
        new_types = [t for t in dict.fromkeys(picked + raw_types) if t != "other"] or ["other"]

        # Merge extracted slots (never overwrite existing)
        for key in ["incident_date", "incident_time", "accused", "witnesses",
                    "injury", "property_loss", "words_or_threats", "description",
                    "force_used", "theft_items", "stolen_phone_imei", "cyber_amount",
                    "transaction_ids", "scammer_contact", "consumer_company",
                    "consumer_order_id", "harassment_mode", "dv_duration", "dv_children",
                    "posh_employer", "posh_role", "posh_icc"]:
            if extracted.get(key) is not None and not slots.get(key):
                slots[key] = extracted[key]
        if extracted.get("incident_place") and not slots.get("incident_place_text"):
            slots["incident_place_text"] = extracted["incident_place"]

        # ── FIX 1: Date contradiction detection ─────────────────────────────
        date_conflict_msg = _has_date_conflict(narrative, extracted.get("incident_date"))
        if date_conflict_msg:
            slots["incident_date"] = None

        # ── v3.3: Relative date tracking — build confirm message ─────────────
        relative_date_display: Optional[str] = None
        t_low = narrative.lower()
        if extracted.get("incident_date") and not date_conflict_msg:
            if any(kw in t_low for kw in _RELATIVE_DATE_KW.get("today", [])):
                relative_date_display = f"today, {_fmt_date_human(extracted['incident_date'])}"
            elif any(kw in t_low for kw in _RELATIVE_DATE_KW.get("yesterday", [])):
                relative_date_display = f"yesterday, {_fmt_date_human(extracted['incident_date'])}"

        if slots.get("incident_date"):
            slots["incident_date"] = _absolute_date(str(slots["incident_date"]))
        new_types = _apply_known_facts(slots, new_types)
        from_profile = list(session.get("from_profile") or [])
        _own_phone_stolen(slots, from_profile)

        sf_all = list(set(list(session.get("safety_flags", [])) + _detect_safety_flags(narrative)))
        probe_queue = _build_probe_queue(
            slots, new_types, date_conflict_msg, relative_date_display
        )
        first_probe = probe_queue[0] if probe_queue else None
        remaining = probe_queue[1:] if probe_queue else []

        # ── v3.3: Cybercrime alert for first probe ───────────────────────────
        show_cyber_alert = "cyber_fraud" in new_types

        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {
                "stage": STAGE_PROBE if first_probe else STAGE_SECTION_SUGGEST,
                "incident_types": new_types, "slots": slots,
                "pending_probes": remaining, "current_probe": first_probe,
                "safety_flags": sf_all, "from_profile": from_profile,
                "date_conflict_msg": date_conflict_msg,
                "relative_date_display": relative_date_display,
                "updated_at": now,
            }},
        )
        if first_probe:
            types_str = ", ".join(type_name(t, language) for t in new_types[:2] if t != "other")
            pdef = PROBE_Q[first_probe]

            # Dynamic message for probe_date_confirm
            if first_probe == "probe_date_confirm" and relative_date_display:
                bot_msg_suffix = (
                    f"I calculated the incident happened on **{relative_date_display}**.\n"
                    "Is that correct?"
                )
            elif first_probe == "probe_date" and date_conflict_msg:
                bot_msg_suffix = date_conflict_msg
            else:
                bot_msg_suffix = _tp(first_probe, language)

            # Cybercrime helpline header
            cyber_header = _tm("cybercrime_alert", language) if show_cyber_alert else ""

            intro = _tm("thanks_sharing" if types_str else "thanks_plain", language, types_str=types_str, suffix=f"{cyber_header}{bot_msg_suffix}")
            return {
                "session_id": sid, "stage": STAGE_PROBE, "probe_key": first_probe,
                "bot_message": intro,
                "input_type": pdef["input_type"],
                "quick_replies": pdef.get("quick_replies", []),
                "skip_label": pdef.get("skip_label"),
                "safety_flags": sf_all,
                "show_cybercrime_alert": show_cyber_alert,
                "completed": False,
                "probe_progress_done": 0,
                "probe_progress_total": await _progress_total(
                    db, sid, session.get("probe_max_total", 0), 0, len(remaining)),
            }
        return await _enter_section_suggest(db, corpus_db, sid, slots, new_types, now, language)

    # ── Probe ─────────────────────────────────────────────────────────────────
    elif stage == STAGE_PROBE:
        cp = current_probe
        if not cp:
            return await _enter_section_suggest(db, corpus_db, sid, slots, incident_types, now, language)
        pdef = PROBE_Q.get(cp, {})
        slot_key = pdef.get("slot")

        # ── v3.3: Resume action — re-ask current probe without advancing ──────
        if action == "resume":
            session_fresh = await db.fir_sessions.find_one({"session_id": sid}, {"relative_date_display": 1})
            rdd = (session_fresh or {}).get("relative_date_display")
            if cp == "probe_date_confirm" and rdd:
                bot_msg = _tm("welcome_back", language, suffix=(
                    f"I calculated the incident happened on **{rdd}**.\nIs that correct?"
                ))
            else:
                bot_msg = _tm("welcome_back", language, suffix=_tp(cp, language))
            # v3.4: Probe progress for "Q X/Y" UI counter
            done_count = len(session.get("probe_history", []))
            total_probes = await _progress_total(
                db, sid, session.get("probe_max_total", 0), done_count, len(pending_probes)
            )
            return {
                "session_id": sid, "stage": STAGE_PROBE, "probe_key": cp,
                "bot_message": bot_msg,
                "input_type": pdef.get("input_type", INPUT_TEXT),
                "quick_replies": pdef.get("quick_replies", []),
                "skip_label": pdef.get("skip_label"),
                "completed": False,
                "probe_progress_done": done_count,
                "probe_progress_total": total_probes,
            }

        if cp == "probe_place_gps" or (cp == "probe_place_text" and gps):
            if gps and action != "skip":
                address = await reverse_geocode(gps["lat"], gps["lng"])
                addr = address or f"{gps['lat']:.4f}, {gps['lng']:.4f}"
                slots["incident_gps"] = gps
                slots["incident_gps_address"] = addr
                await db.fir_sessions.update_one(
                    {"session_id": sid},
                    {"$set": {"stage": STAGE_GPS_CONFIRM, "slots": slots, "updated_at": now}},
                )
                return {
                    "session_id": sid, "stage": STAGE_GPS_CONFIRM,
                    "bot_message": _tm("gps_found", language, addr=addr),
                    "input_type": INPUT_QUICK_REPLY,
                    "quick_replies": [_tm("gps_yes", language), _tm("gps_no", language)],
                    "confirmed_address": addr, "completed": False,
                }
            elif action == "skip" or not (user_message or "").strip():
                # ── v3.3: GPS declined/skipped — record source ───────────────
                slots["incident_gps"] = {"source": "skipped"}
                await db.fir_sessions.update_one(
                    {"session_id": sid},
                    {"$set": {"slots": slots, "updated_at": now}},
                )
                return await _advance_probe(db, corpus_db, sid, slots, pending_probes, incident_types, now, completed_probe=cp, language=language)
            else:
                # ── B-113: a free-typed answer here (e.g. the web "GPS
                # unavailable" fallback box, which shows a plain text input
                # for this exact probe, or a citizen typing "yes" instead of
                # tapping the Get GPS Location button) used to fall into the
                # branch above and be silently treated as an explicit skip
                # -- no gps payload, no 'skip' action, nothing recorded, no
                # acknowledgment, flow just jumped to the next question as
                # if nothing had been typed at all. Store it as a manual
                # location note and say so, instead of discarding it.
                text = user_message.strip()
                # ── B-112: a reply that only answers the yes/no question
                # ("Yes, use GPS", "ok", "no") carries no location at all.
                # Write NEITHER slot — incident_gps_address is the first slot
                # the summary's "Where:" line and the draft's "Place of
                # incident" read, and _is_valid_place_response() accepts
                # three filler words happily. Say plainly that no coordinates
                # were captured, and ask for the place in words next if none
                # has been given yet.
                if _is_bare_gps_answer(text):
                    slots["incident_gps"] = {"source": "unavailable_no_coords", "answer": text}
                    await db.fir_sessions.update_one(
                        {"session_id": sid},
                        {"$set": {"slots": slots, "updated_at": now}},
                    )
                    if not slots.get("incident_place_text") and "probe_place_text" not in pending_probes:
                        pending_probes = ["probe_place_text"] + list(pending_probes)
                    return await _advance_probe(
                        db, corpus_db, sid, slots, pending_probes, incident_types, now,
                        completed_probe=cp, language=language,
                        ack_message=_tm("gps_not_captured", language),
                    )
                # A reply that names a real place ("yes, near Ameerpet metro")
                # is still kept as a manual location note (B-113 behaviour).
                slots["incident_gps"] = {"source": "manual_text", "text": text}
                slots["incident_gps_address"] = text
                await db.fir_sessions.update_one(
                    {"session_id": sid},
                    {"$set": {"slots": slots, "updated_at": now}},
                )
                return await _advance_probe(
                    db, corpus_db, sid, slots, pending_probes, incident_types, now,
                    completed_probe=cp, language=language,
                    ack_message=_tm("gps_text_noted", language, text=text),
                )

        elif cp == "probe_evidence":
            if action in ("skip", "upload_done"):
                return await _advance_probe(db, corpus_db, sid, slots, pending_probes, incident_types, now, completed_probe=cp, language=language)
            return {
                "session_id": sid, "stage": STAGE_PROBE, "probe_key": cp,
                "bot_message": _tp(cp, language), "input_type": INPUT_EVIDENCE,
                "skip_label": pdef.get("skip_label"), "quick_replies": [], "completed": False,
            }

        elif slot_key:
            if action == "skip":
                if cp == "probe_cyber_amount":
                    # The skip button here says "No money was lost": keep that
                    # answer, and don't ask for the ID of a payment never made.
                    slots["cyber_amount"] = pdef["skip_label"]
                    pending_probes = [p for p in pending_probes if p != "probe_transaction_ids"]
                    await db.fir_sessions.update_one(
                        {"session_id": sid},
                        {"$set": {"slots": slots, "pending_probes": pending_probes, "updated_at": now}},
                    )

            elif user_message:
                # ── FIX 2 & 3: Place validation + parked_questions ───────────
                if cp == "probe_place_text":
                    if _is_valid_place_response(user_message):
                        slots["incident_place_text"] = user_message
                        await db.fir_sessions.update_one(
                            {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                        )
                    else:
                        # Park the off-topic response and RE-ASK the same probe
                        await db.fir_sessions.update_one(
                            {"session_id": sid},
                            {
                                "$push": {"parked_questions": {
                                    "probe": cp,
                                    "user_response": user_message,
                                    "reason": "off_topic",
                                    "timestamp": now,
                                }},
                                "$set": {"updated_at": now},
                            },
                        )
                        # Return the same probe question again with a note
                        return {
                            "session_id": sid, "stage": STAGE_PROBE, "probe_key": cp,
                            "bot_message": _tm("place_off_topic", language, suffix=_tp(cp, language)),
                            "input_type": pdef["input_type"],
                            "quick_replies": pdef.get("quick_replies", []),
                            "skip_label": pdef.get("skip_label"),
                            "completed": False,
                        }

                # ── DHARA-B009: Date/time validation before it reaches a draft ──
                elif cp == "probe_date":
                    date_err = _date_validation_error(user_message)
                    if date_err:
                        return {
                            "session_id": sid, "stage": STAGE_PROBE, "probe_key": cp,
                            "bot_message": date_err,
                            "input_type": pdef["input_type"],
                            "quick_replies": pdef.get("quick_replies", []),
                            "skip_label": pdef.get("skip_label"), "completed": False,
                        }
                    # One answer can hold both: "yesterday, 7 pm".
                    day_part, time_part = _split_date_time(user_message)
                    if time_part and not _validate_time_input(time_part):
                        return {
                            "session_id": sid, "stage": STAGE_PROBE, "probe_key": cp,
                            "bot_message": _tm("bad_time", language),
                            "input_type": pdef["input_type"], "quick_replies": [],
                            "skip_label": pdef.get("skip_label"), "completed": False,
                        }
                    if time_part:
                        slots["incident_time"] = time_part
                    slots["incident_date"] = _absolute_date(day_part) if day_part else None
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )

                elif cp == "probe_time":
                    if not _validate_time_input(user_message):
                        return {
                            "session_id": sid, "stage": STAGE_PROBE, "probe_key": cp,
                            "bot_message": _tm("bad_time", language),
                            "input_type": pdef["input_type"],
                            "quick_replies": pdef.get("quick_replies", []),
                            "skip_label": pdef.get("skip_label"), "completed": False,
                        }
                    slots["incident_time"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )

                # ── FIX 4: Accused slot guard ────────────────────────────────
                elif cp == "probe_accused":
                    if _is_witness_answer_in_accused_probe(user_message):
                        # User is answering about witnesses, not accused
                        # Route to witnesses slot if not already set
                        if not slots.get("witnesses"):
                            slots["witnesses"] = user_message
                        slots["accused"] = "Not identified by complainant"
                        await db.fir_sessions.update_one(
                            {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                        )
                    else:
                        slots["accused"] = user_message
                        await db.fir_sessions.update_one(
                            {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                        )

                # ── FIX 5: Witness vague answer → follow-up probe ─────────────
                elif cp == "probe_witnesses":
                    slots["witnesses"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                    # The question itself asks for names or numbers, so a short
                    # "yes, two people" is accepted without asking again.

                elif cp == "probe_witnesses_detail":
                    # Append detail to existing witnesses string
                    existing = slots.get("witnesses", "")
                    slots["witnesses_detail"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )

                # ── FIX 6: Phone validation + one retry ──────────────────────
                elif cp == "probe_informant_phone":
                    user_message = _spoken_phone_to_digits(user_message)
                    if not _is_valid_phone(user_message):
                        phone_retry_done = session.get("phone_retry_done", False)
                        if not phone_retry_done:
                            # One retry
                            await db.fir_sessions.update_one(
                                {"session_id": sid},
                                {"$set": {
                                    "phone_retry_done": True,
                                    "current_probe": "probe_informant_phone_retry",
                                    "updated_at": now,
                                }},
                            )
                            return {
                                "session_id": sid, "stage": STAGE_PROBE,
                                "probe_key": "probe_informant_phone_retry",
                                "bot_message": _tp("probe_informant_phone_retry", language),
                                "input_type": PROBE_Q["probe_informant_phone_retry"]["input_type"],
                                "skip_label": PROBE_Q["probe_informant_phone_retry"]["skip_label"],
                                "quick_replies": [], "completed": False,
                            }
                        else:
                            # Second attempt — accept whatever they give (maybe they have a reason)
                            slots["informant_phone"] = user_message
                            await db.fir_sessions.update_one(
                                {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                            )
                    else:
                        slots["informant_phone"] = user_message
                        await db.fir_sessions.update_one(
                            {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                        )

                elif cp == "probe_informant_phone_retry":
                    # Accept whatever is given at this point
                    user_message = _spoken_phone_to_digits(user_message)
                    slots["informant_phone"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )

                elif cp == "probe_injury":
                    # DHARA-B011: the old check `"injur" in ml` matched the
                    # substring "injur" inside "No — no injuries" itself,
                    # silently flipping an explicit negative answer to "yes".
                    # Quick-reply options always start with "Yes"/"No" — use
                    # that deterministically instead of substring matching.
                    ml = user_message.lower().strip()
                    slots["injury"] = "yes" if _is_affirmative(user_message) else "no"  # DHARA-P0-2
                    if slots["injury"] == "no":
                        # DHARA-B010: don't ask for a Medico-Legal Certificate
                        # once the citizen has already said no one was injured.
                        pending_probes = [p for p in pending_probes if p != "probe_assault_mlc"]
                    elif not slots.get("assault_mlc"):
                        pending_probes = _with(pending_probes, "probe_assault_mlc")
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "pending_probes": pending_probes, "updated_at": now}}
                    )
                elif cp == "probe_harassment_online":
                    slots["harassment_mode"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                # ── v3.3: New probe handlers ─────────────────────────────────
                elif cp == "probe_force_used":
                    # DHARA-B010/B011: the old check `"force" in m_lower`
                    # matched the substring "force" inside "No, no force"
                    # itself, flipping an explicit negative into force=yes —
                    # which then wrongly kept BNS 309 Robbery suggested.
                    m_lower = user_message.lower().strip()
                    force = _is_affirmative(user_message)  # DHARA-P0-2
                    slots["force_used"] = "yes" if force else "no"
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                    # Robbery upgrade: if force confirmed AND theft, add robbery
                    if force and "theft" in incident_types and "robbery" not in incident_types:
                        new_types = list(incident_types) + ["robbery"]
                        # Re-run section retrieval
                        new_sections, _ = await suggest_sections(corpus_db, new_types, slots, language)
                        # Ask about injury next, unless the story already said.
                        # The hospital question follows only after a "yes".
                        new_pending = list(pending_probes)
                        if not slots.get("injury"):
                            new_pending = _with(new_pending, "probe_injury")
                        elif slots["injury"] == "yes" and not slots.get("assault_mlc"):
                            new_pending = _with(new_pending, "probe_assault_mlc")
                        await db.fir_sessions.update_one(
                            {"session_id": sid},
                            {"$set": {
                                "incident_types": new_types,
                                "suggested_sections": new_sections,
                                "pending_probes": new_pending,
                                "updated_at": now,
                            }}
                        )
                        pending_probes = new_pending
                        incident_types = new_types

                elif cp in ("probe_stolen_phone_imei", "probe_stolen_phone_imei_confirmed"):
                    slots["stolen_phone_imei"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                elif cp == "probe_sim_blocked":
                    slots["sim_blocked"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                elif cp == "probe_incident_place_detail":
                    slots["incident_place_detail"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                # ── B-75: theft-items answer decides whether the phone/SIM
                # probes are still relevant, instead of always asking them ──
                elif cp == "probe_theft_items":
                    slots["theft_items"] = user_message
                    if _mentions_phone(user_message):
                        # Already know a phone was stolen -- swap in the
                        # variant that skips straight to asking for the
                        # IMEI instead of re-asking "was a phone stolen?".
                        pending_probes = [
                            "probe_stolen_phone_imei_confirmed" if p == "probe_stolen_phone_imei" else p
                            for p in pending_probes
                        ]
                        from_profile = list(session.get("from_profile") or [])
                        if _own_phone_stolen(slots, from_profile):
                            pending_probes = pending_probes + ["probe_informant_phone"]
                            await db.fir_sessions.update_one(
                                {"session_id": sid}, {"$set": {"from_profile": from_profile}})
                        if str(slots.get("stolen_phone_imei") or "").startswith("N/A"):
                            # They went back and added a phone to the list.
                            slots["stolen_phone_imei"] = None
                            pending_probes = _with(pending_probes, "probe_stolen_phone_imei_confirmed")
                    else:
                        # Nothing stolen sounds like a phone — asking "Was a
                        # phone stolen?" right after would just repeat a
                        # question the citizen already answered. Mark both
                        # phone-specific slots as not applicable and drop
                        # them from the queue instead of asking them.
                        slots["stolen_phone_imei"] = "N/A — no phone reported stolen"
                        slots["sim_blocked"] = "N/A — no phone reported stolen"
                        pending_probes = [
                            p for p in pending_probes
                            if p not in ("probe_stolen_phone_imei", "probe_stolen_phone_imei_confirmed", "probe_sim_blocked")
                        ]
                    await db.fir_sessions.update_one(
                        {"session_id": sid},
                        {"$set": {"slots": slots, "pending_probes": pending_probes, "updated_at": now}}
                    )
                elif cp == "probe_transaction_ids":
                    slots["transaction_ids"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                elif cp == "probe_scammer_contact":
                    slots["scammer_contact"] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )
                # ── B-114: probe_date_confirm has slot == "incident_date" (so
                # it reaches this generic fallback), but it is a confirm/
                # reject quick-reply, not a free-text date. Writing the raw
                # reply ("Yes, that's correct 20:00") into slots["incident_date"]
                # here clobbered the already-parsed date before the dedicated
                # confirm/reject handler below ever ran, so the FIR draft's
                # "When:" line showed the confirmation text instead of a date.
                # Let that handler own incident_date/date_confirmed entirely.
                elif cp == "probe_date_confirm":
                    pass
                else:
                    if cp == "probe_cyber_amount" and not slots.get("transaction_ids"):
                        pending_probes = _with(pending_probes, "probe_transaction_ids")
                        await db.fir_sessions.update_one(
                            {"session_id": sid}, {"$set": {"pending_probes": pending_probes}}
                        )
                    slots[slot_key] = user_message
                    await db.fir_sessions.update_one(
                        {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                    )

        # ── v3.3: Handle probe_date_confirm (quick-reply probe, not text) ───
        if cp == "probe_date_confirm":
            m_lower = (user_message or "").lower()
            if "no" in m_lower or "correct" in m_lower and "yes" not in m_lower:
                # User wants to correct — clear date and prepend probe_date
                slots["incident_date"] = None
                slots["date_confirmed"] = None
                new_pending = ["probe_date"] + pending_probes
                await db.fir_sessions.update_one(
                    {"session_id": sid},
                    {"$set": {"slots": slots, "pending_probes": new_pending, "updated_at": now}}
                )
                return await _advance_probe(db, corpus_db, sid, slots, new_pending, incident_types, now, completed_probe=cp, language=language)
            else:
                # User confirmed — mark as confirmed
                slots["date_confirmed"] = True
                await db.fir_sessions.update_one(
                    {"session_id": sid}, {"$set": {"slots": slots, "updated_at": now}}
                )

        return await _advance_probe(db, corpus_db, sid, slots, pending_probes, incident_types, now, completed_probe=cp, language=language)

    # ── GPS Confirm ───────────────────────────────────────────────────────────
    elif stage == STAGE_GPS_CONFIRM:
        if action == "resume":
            # Coming back to the app is not a "no": show the address again.
            addr = slots.get("incident_gps_address") or ""
            return {
                "session_id": sid, "stage": STAGE_GPS_CONFIRM,
                "bot_message": _tm("gps_found", language, addr=addr),
                "input_type": INPUT_QUICK_REPLY,
                "quick_replies": [_tm("gps_yes", language), _tm("gps_no", language)],
                "confirmed_address": addr, "completed": False,
            }
        yes = (action == "confirm" or _is_label(user_message, "gps_yes")
               or (not _is_label(user_message, "gps_no") and _is_affirmative(user_message or "")))
        if not yes:
            # User rejected GPS address — clear it, keep text description
            slots["incident_gps"] = None
            slots["incident_gps_address"] = None
            await db.fir_sessions.update_one(
                {"session_id": sid},
                {"$set": {"slots": slots, "updated_at": now}},
            )
        # pending_probes in DB still holds remaining probes (those after probe_place_gps)
        session_fresh = await db.fir_sessions.find_one({"session_id": sid})
        pp = list(session_fresh.get("pending_probes", []))
        slots_fresh = dict(session_fresh.get("slots", {}))
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {"stage": STAGE_PROBE, "updated_at": now}},
        )
        if not yes and not slots_fresh.get("incident_place_text"):
            # Wrong location and no place in words yet: ask for it in words.
            return await _advance_probe(db, corpus_db, sid, slots_fresh, _with(pp, "probe_place_text"),
                                        incident_types, now, language=language)
        return await _advance_probe(db, corpus_db, sid, slots_fresh, pp, incident_types, now,
                                    completed_probe=current_probe, language=language)

    # ── Section Suggest ───────────────────────────────────────────────────────
    elif stage == STAGE_SECTION_SUGGEST:
        # Only sessions saved by an earlier version are still here; sections and
        # summary are now one screen.
        return await _enter_section_suggest(
            db, corpus_db, sid, slots, incident_types, now, language)

    # ── Read Back ─────────────────────────────────────────────────────────────
    elif stage == STAGE_READ_BACK:
        if action == "resume":
            # Reopening the app shows the check screen again. It used to be
            # taken as a "yes" and wrote the letter straight away.
            return await _enter_section_suggest(
                db, corpus_db, sid, slots, incident_types, now, language)
        msg_lower = (user_message or action or "").lower().strip()
        # DHARA-P0-2: also match the translated "Edit something" button and
        # non-English "no" — tapping "कुछ बदलें" used to skip straight to the draft.
        _edit_labels = {v.lower() for v in _STATIC_TRANS.get("edit_something", {}).values()}
        if ("edit" in msg_lower or msg_lower.startswith("no") or _is_negative(msg_lower)
                or any(lbl and lbl in msg_lower for lbl in _edit_labels)):
            # DHARA-B012: move to a dedicated correction stage instead of
            # looping back into STAGE_READ_BACK. The old code re-used this
            # same branch to interpret the *next* message too — a correction
            # sentence that happened to contain "no" (e.g. "no force was
            # used") re-triggered this same prompt forever, and anything
            # else silently skipped straight to draft generation with the
            # correction never applied.
            await db.fir_sessions.update_one(
                {"session_id": sid}, {"$set": {"stage": STAGE_CORRECTION, "updated_at": now}},
            )
            return {
                "session_id": sid, "stage": STAGE_CORRECTION,
                "bot_message": _tm("what_to_change", language),
                "input_type": INPUT_TEXT, "quick_replies": [], "completed": False,
            }
        # Generate draft
        sections = session.get("suggested_sections", [])
        evidence_files = list(session.get("evidence_files", []))
        await db.fir_sessions.update_one(
            {"session_id": sid}, {"$set": {"stage": STAGE_DRAFT, "updated_at": now}},
        )
        draft_text = await generate_draft(
            slots, sections, evidence_files, language, language_name, llm_key,
            incident_types=incident_types,
        )
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {"draft": draft_text, "stage": STAGE_COMPLETED, "status": "completed", "updated_at": now}},
        )
        return {
            "session_id": sid, "stage": STAGE_COMPLETED,
            "bot_message": _tm("draft_ready", language),
            "input_type": INPUT_DONE, "quick_replies": [],
            "draft": draft_text, "completed": True,
        }

    # ── Correction (DHARA-B012) ────────────────────────────────────────────────
    # Parses a free-text correction into canonical slot fields via a small,
    # targeted LLM extraction — never stores the raw correction sentence as
    # a fact itself — then re-runs the Citation Guard (suggest_sections) so
    # section suggestions stay consistent with the corrected facts, and
    # returns to STAGE_READ_BACK so the citizen reviews the updated summary
    # before a draft is ever generated.
    elif stage == STAGE_CORRECTION:
        correction_text = (user_message or "").strip()
        if action == "resume":
            correction_text = ""
        if len(correction_text) < 2:
            return {
                "session_id": sid, "stage": STAGE_CORRECTION,
                "bot_message": _tm("what_to_change", language),
                "input_type": INPUT_TEXT, "quick_replies": [], "completed": False,
            }
        updates = await extract_correction_llm(correction_text, llm_key, slots)
        # Validate any corrected date/time deterministically before accepting it
        date_correction_err = None
        if updates.get("incident_date"):
            date_correction_err = _date_validation_error(updates["incident_date"])
            if date_correction_err:
                updates.pop("incident_date", None)
        if updates.get("incident_time") and not _validate_time_input(updates["incident_time"]):
            updates.pop("incident_time", None)
        for k, v in updates.items():
            if k == "incident_place_text":
                slots["incident_place_text"] = v
                slots["incident_gps_address"] = None  # manual correction overrides any GPS-resolved address
            elif k == "incident_date":
                slots[k] = _absolute_date(str(v))
            else:
                slots[k] = v
        incident_types = _apply_known_facts(slots, incident_types)
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {
                "incident_types": incident_types, "updated_at": now,
                "from_profile": [f for f in session.get("from_profile", []) if f not in updates],
            }},
        )
        # _enter_section_suggest looks the sections up again, so a correction
        # such as "no force was used" also drops BNS 309.
        note = _tm("updated" if updates else "not_updated", language)
        if date_correction_err:
            note = date_correction_err if not updates else f"{note}\n\n{date_correction_err}"
        return await _enter_section_suggest(
            db, corpus_db, sid, slots, incident_types, now, language, note=note)

    elif stage == STAGE_COMPLETED:
        return {
            "session_id": sid, "stage": STAGE_COMPLETED,
            "bot_message": _tm("draft_already", language),
            "input_type": INPUT_DONE, "draft": session.get("draft", ""),
            "quick_replies": [], "completed": True,
        }

    # ── B-110: self-heal a session wedged mid-generation ───────────────────────
    # STAGE_READ_BACK writes stage=STAGE_DRAFT *before* awaiting generate_draft(),
    # then writes STAGE_COMPLETED only after it returns. generate_draft() itself
    # always returns (its own try/except falls back to a deterministic template
    # on any LLM error), so this used to be safe — but the request itself can
    # still be cut off mid-await by a slow LLM call colliding with the host's
    # own sleep/restart behavior (the B-80/B-105/B-107 family), which leaves the
    # session parked at stage="draft" forever: every later message (including
    # "resume"/"draft"/"next") fell through every branch above with no match
    # and got "Unknown stage: draft" back, with no way to recover.
    # Fix: treat landing back here with stage=STAGE_DRAFT as "retry generation"
    # instead of an error, using the same slots/sections already on the session.
    elif stage == STAGE_DRAFT:
        sections = session.get("suggested_sections", [])
        evidence_files = list(session.get("evidence_files", []))
        draft_text = await generate_draft(
            slots, sections, evidence_files, language, language_name, llm_key,
            incident_types=incident_types,
        )
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {"draft": draft_text, "stage": STAGE_COMPLETED, "status": "completed", "updated_at": now}},
        )
        return {
            "session_id": sid, "stage": STAGE_COMPLETED,
            "bot_message": _tm("draft_ready", language),
            "input_type": INPUT_DONE, "quick_replies": [],
            "draft": draft_text, "completed": True,
        }

    return {"error": f"Unknown stage: {stage}", "session_id": sid}


async def _advance_probe(
    db, corpus_db, sid: str, slots: dict,
    pending_probes: list[str], incident_types: list[str], now: str,
    completed_probe: Optional[str] = None,
    language: str = "en",
    ack_message: Optional[str] = None,
) -> dict:
    """Advance to next probe in queue, or enter section_suggest if none left.

    B-113: ack_message, when given, is prepended to whatever bot_message
    this call would otherwise return (the next probe's question, or the
    section_suggest summary). Used so a probe that accepted an unusual but
    valid answer (e.g. typed text answering the GPS probe) can say so,
    instead of silently moving on with no visible acknowledgment at all.
    """
    # ── v3.3: Track answered probe for back navigation ──────────────────────
    if completed_probe and completed_probe in PROBE_Q:
        pdef_done = PROBE_Q[completed_probe]
        slot_key = pdef_done.get("slot")
        # Store None as "restore value" — going back should clear the slot
        # so the user can re-answer with a fresh prompt
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$push": {"probe_history": {"probe": completed_probe, "slot": slot_key, "value": None}}},
        )
    if pending_probes:
        next_probe = pending_probes[0]
        remaining = pending_probes[1:]
        await db.fir_sessions.update_one(
            {"session_id": sid},
            {"$set": {"pending_probes": remaining, "current_probe": next_probe, "updated_at": now}},
        )
        pdef = PROBE_Q[next_probe]
        # Dynamic message for probe_date_confirm; also fetch probe_history for progress counter
        session_fresh = await db.fir_sessions.find_one(
            {"session_id": sid}, {"relative_date_display": 1, "probe_history": 1, "probe_max_total": 1}
        )
        rdd = session_fresh.get("relative_date_display") if session_fresh else None
        if next_probe == "probe_date_confirm" and rdd:
            bot_msg = f"I calculated the incident happened on **{rdd}**.\nIs that correct?"
        else:
            bot_msg = _tp(next_probe, language)
        if ack_message:
            bot_msg = f"{ack_message}\n\n{bot_msg}"
        # v3.4: Compute probe progress for "Q X/Y" frontend counter
        done_count = len((session_fresh or {}).get("probe_history", []))
        total_probes = await _progress_total(
            db, sid, (session_fresh or {}).get("probe_max_total", 0), done_count, len(remaining)
        )
        return {
            "session_id": sid, "stage": STAGE_PROBE, "probe_key": next_probe,
            "bot_message": bot_msg,
            "input_type": pdef["input_type"],
            "quick_replies": pdef.get("quick_replies", []),
            "skip_label": pdef.get("skip_label"), "completed": False,
            "probe_progress_done": done_count,
            "probe_progress_total": total_probes,
        }
    result = await _enter_section_suggest(db, corpus_db, sid, slots, incident_types, now, language)
    if ack_message:
        result["bot_message"] = f"{ack_message}\n\n{result.get('bot_message', '')}"
    return result


async def _enter_section_suggest(
    db, corpus_db, sid: str, slots: dict, incident_types: list[str], now: str, language: str = "en",
    note: Optional[str] = None,
) -> dict:
    """Look up the law sections and show everything on one check screen: what
    the person said, and the suggested sections. These were two screens in a
    row, each asking for a "yes"."""
    confirmed, dropped = await suggest_sections(corpus_db, incident_types, slots, language)
    await db.fir_sessions.update_one(
        {"session_id": sid},
        {"$set": {
            "stage": STAGE_READ_BACK,
            "slots": slots,
            "suggested_sections": confirmed,
            "dropped_sections": dropped,
            "updated_at": now,
        }},
    )
    session = await db.fir_sessions.find_one(
        {"session_id": sid}, {"evidence_files": 1, "from_profile": 1}) or {}
    summary = _build_summary(
        slots, confirmed, incident_types, language,
        session.get("evidence_files"), session.get("from_profile"),
    )
    msg = _tm("summary_correct", language, summary=summary)
    return {
        "session_id": sid, "stage": STAGE_READ_BACK,
        "bot_message": f"{note}\n\n{msg}" if note else msg,
        "input_type": INPUT_CONFIRM,
        "quick_replies": [_tm("yes_generate", language), _tm("edit_something", language)],
        "slots_preview": slots,
        "suggested_sections": confirmed,
        "dropped_sections": dropped,  # Issue 9: expose dropped sections for drawer
        "completed": False,
    }
