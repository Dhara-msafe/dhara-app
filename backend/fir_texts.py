"""
Words shown in the police complaint interview (fir_engine.py) that are shared
by the questions, the summary and the letter: button labels, incident type
names and the list of details collected. Hindi, Marathi and Tamil fall back
to English when a translation is missing.
"""
from __future__ import annotations

from typing import Optional

# Tappable answers and "skip" labels. The English text is what is stored and
# what the letter uses; the translations are only for the screen.
REPLIES: dict[str, dict[str, str]] = {
    "Yes — injuries occurred": {"hi": "हाँ, चोट लगी", "mr": "होय, दुखापत झाली", "ta": "ஆம், காயம் ஏற்பட்டது"},
    "No — no injuries": {"hi": "नहीं, चोट नहीं लगी", "mr": "नाही, दुखापत झाली नाही", "ta": "இல்லை, காயம் இல்லை"},
    "Yes, force was used": {"hi": "हाँ, ज़बरदस्ती हुई", "mr": "होय, बळाचा वापर झाला", "ta": "ஆம், பலவந்தம் செய்தார்கள்"},
    "No, no force": {"hi": "नहीं, ज़बरदस्ती नहीं हुई", "mr": "नाही, बळाचा वापर झाला नाही", "ta": "இல்லை, பலவந்தம் இல்லை"},
    "Online only": {"hi": "सिर्फ़ ऑनलाइन", "mr": "फक्त ऑनलाइन", "ta": "ஆன்லைனில் மட்டும்"},
    "In person only": {"hi": "सिर्फ़ आमने-सामने", "mr": "फक्त प्रत्यक्ष", "ta": "நேரில் மட்டும்"},
    "Both online and in person": {"hi": "दोनों तरह से", "mr": "दोन्ही प्रकारे", "ta": "இரண்டும்"},
    "Yes, children are affected": {"hi": "हाँ, बच्चे प्रभावित हैं", "mr": "होय, मुलांवर परिणाम झाला आहे", "ta": "ஆம், குழந்தைகள் பாதிக்கப்பட்டுள்ளனர்"},
    "No children involved": {"hi": "नहीं, बच्चे नहीं हैं", "mr": "नाही, मुले नाहीत", "ta": "இல்லை, குழந்தைகள் இல்லை"},
    "Yes — ICC complaint filed": {"hi": "हाँ, ICC में शिकायत की है", "mr": "होय, ICC कडे तक्रार केली आहे", "ta": "ஆம், ICC யிடம் புகார் அளித்தேன்"},
    "No — filing directly with police": {"hi": "नहीं, सीधे पुलिस को बता रहे हैं", "mr": "नाही, थेट पोलिसांकडे तक्रार", "ta": "இல்லை, நேரடியாக காவல்துறையிடம்"},
    "No ICC at my workplace": {"hi": "मेरे यहाँ ICC नहीं है", "mr": "माझ्या कामाच्या ठिकाणी ICC नाही", "ta": "என் பணியிடத்தில் ICC இல்லை"},
    "Yes, SIM blocked": {"hi": "हाँ, SIM ब्लॉक है", "mr": "होय, SIM ब्लॉक केले", "ta": "ஆம், SIM தடுக்கப்பட்டது"},
    "Not yet — I'll do it now": {"hi": "अभी नहीं, अब करता/करती हूँ", "mr": "अजून नाही, आता करतो/करते", "ta": "இன்னும் இல்லை, இப்போது செய்கிறேன்"},
    "No SIM was stolen": {"hi": "SIM चोरी नहीं हुआ", "mr": "SIM चोरी झाले नाही", "ta": "SIM திருடப்படவில்லை"},
    "Yes, that's correct": {"hi": "हाँ, यह सही है", "mr": "होय, हे बरोबर आहे", "ta": "ஆம், சரிதான்"},
    "No, let me correct the date": {"hi": "नहीं, तारीख बदलनी है", "mr": "नाही, तारीख बदलायची आहे", "ta": "இல்லை, தேதியை மாற்ற வேண்டும்"},
    # skip labels
    "Skip": {"hi": "छोड़ें", "mr": "वगळा", "ta": "தவிர்"},
    "I don't remember": {"hi": "याद नहीं", "mr": "आठवत नाही", "ta": "நினைவில்லை"},
    "No money was lost": {"hi": "पैसे नहीं गए", "mr": "पैसे गेले नाहीत", "ta": "பணம் இழக்கவில்லை"},
    "Not known": {"hi": "पता नहीं", "mr": "माहीत नाही", "ta": "தெரியாது"},
    "No witnesses": {"hi": "कोई गवाह नहीं", "mr": "साक्षीदार नाहीत", "ta": "சாட்சிகள் இல்லை"},
    "Not available right now": {"hi": "अभी उपलब्ध नहीं", "mr": "आत्ता उपलब्ध नाही", "ta": "இப்போது இல்லை"},
    "No evidence to upload": {"hi": "कोई सबूत नहीं है", "mr": "पुरावा नाही", "ta": "சான்றுகள் இல்லை"},
    "Skip — I'll share it at the station": {"hi": "छोड़ें, थाने में बताऊँगा/बताऊँगी", "mr": "वगळा, पोलीस ठाण्यात सांगेन", "ta": "தவிர், காவல் நிலையத்தில் தருகிறேன்"},
    "No phone stolen / Don't know IMEI": {"hi": "फ़ोन चोरी नहीं हुआ / IMEI पता नहीं", "mr": "फोन चोरी नाही / IMEI माहीत नाही", "ta": "தொலைபேசி திருடப்படவில்லை / IMEI தெரியாது"},
    "Don't know IMEI": {"hi": "IMEI पता नहीं", "mr": "IMEI माहीत नाही", "ta": "IMEI தெரியாது"},
    "No additional details": {"hi": "और कुछ नहीं", "mr": "आणखी काही नाही", "ta": "வேறு விவரம் இல்லை"},
    "Don't have them right now": {"hi": "अभी मेरे पास नहीं है", "mr": "आत्ता माझ्याकडे नाही", "ta": "இப்போது என்னிடம் இல்லை"},
    "Don't have any contact details": {"hi": "कोई जानकारी नहीं है", "mr": "काही माहिती नाही", "ta": "எந்த விவரமும் இல்லை"},
    "Don't have one": {"hi": "मेरे पास नहीं है", "mr": "माझ्याकडे नाही", "ta": "என்னிடம் இல்லை"},
    "No, text description is enough": {"hi": "नहीं, लिखा हुआ काफ़ी है", "mr": "नाही, लिहिलेले पुरेसे आहे", "ta": "வேண்டாம், எழுதியது போதும்"},
    "Keep as is": {"hi": "ऐसे ही रखें", "mr": "असेच ठेवा", "ta": "அப்படியே வைக்கவும்"},
}


def tr_reply(text: Optional[str], lang: str) -> Optional[str]:
    """Button label in the person's language."""
    return REPLIES.get(text or "", {}).get(lang) or text


def reply_to_english(text: Optional[str], options: list[str]) -> Optional[str]:
    """A tapped translated button back to its English text; other text unchanged."""
    t = (text or "").strip()
    for en in options:
        if t and t in REPLIES.get(en, {}).values():
            return en
    return text


HELPLINES: dict[str, dict[str, str]] = {
    "112": {"hi": "पुलिस / आपातकाल", "mr": "पोलीस / आपत्काल", "ta": "காவல்துறை / அவசரம்"},
    "181": {"hi": "महिला हेल्पलाइन", "mr": "महिला हेल्पलाइन", "ta": "பெண்கள் உதவி எண்"},
    "108": {"hi": "एम्बुलेंस", "mr": "रुग्णवाहिका", "ta": "ஆம்புலன்ஸ்"},
    "15100": {"hi": "NALSA कानूनी सहायता", "mr": "NALSA कायदेशीर मदत", "ta": "NALSA சட்ட உதவி"},
}


TYPE_NAMES: dict[str, dict[str, str]] = {
    "theft": {"en": "theft", "hi": "चोरी", "mr": "चोरी", "ta": "திருட்டு"},
    "robbery": {"en": "robbery", "hi": "लूट", "mr": "लूट", "ta": "கொள்ளை"},
    "assault": {"en": "assault", "hi": "मारपीट", "mr": "मारहाण", "ta": "தாக்குதல்"},
    "harassment": {"en": "harassment", "hi": "उत्पीड़न", "mr": "छळ", "ta": "தொல்லை"},
    "sexual_harassment": {"en": "sexual harassment", "hi": "यौन उत्पीड़न", "mr": "लैंगिक छळ", "ta": "பாலியல் தொல்லை"},
    "stalking": {"en": "stalking", "hi": "पीछा करना", "mr": "पाठलाग", "ta": "பின்தொடர்தல்"},
    "cyber_fraud": {"en": "online fraud", "hi": "ऑनलाइन धोखाधड़ी", "mr": "ऑनलाइन फसवणूक", "ta": "ஆன்லைன் மோசடி"},
    "domestic_violence": {"en": "domestic violence", "hi": "घरेलू हिंसा", "mr": "घरगुती हिंसाचार", "ta": "குடும்ப வன்முறை"},
    "posh": {"en": "workplace harassment", "hi": "कार्यस्थल पर उत्पीड़न", "mr": "कामाच्या ठिकाणी छळ", "ta": "பணியிடத் தொல்லை"},
    "consumer_fraud": {"en": "consumer fraud", "hi": "ग्राहक से धोखाधड़ी", "mr": "ग्राहकाची फसवणूक", "ta": "நுகர்வோர் மோசடி"},
    "murder": {"en": "murder", "hi": "हत्या", "mr": "खून", "ta": "கொலை"},
}


def type_name(t: str, lang: str) -> str:
    names = TYPE_NAMES.get(t, {})
    return names.get(lang) or names.get("en") or t.replace("_", " ")


# Every answer the interview can hold, in the order the summary and the letter
# list them. One list for both, so an answer can never reach one and not the
# other. (slot, icon, labels)
DETAILS: list[tuple[str, str, dict[str, str]]] = [
    ("incident_place_detail", "📍", {"en": "More about the place", "hi": "जगह की और जानकारी", "mr": "ठिकाणाची अधिक माहिती", "ta": "இடம் பற்றி மேலும்"}),
    ("accused", "👤", {"en": "Accused", "hi": "आरोपी", "mr": "आरोपी", "ta": "குற்றம் சாட்டப்பட்டவர்"}),
    ("scammer_contact", "☎️", {"en": "Scammer's contact", "hi": "ठग का संपर्क", "mr": "फसवणाऱ्याचा संपर्क", "ta": "மோசடி செய்தவரின் தொடர்பு"}),
    ("theft_items", "🧳", {"en": "Stolen items", "hi": "चोरी हुआ सामान", "mr": "चोरीला गेलेल्या वस्तू", "ta": "திருடப்பட்ட பொருட்கள்"}),
    ("stolen_phone_imei", "📱", {"en": "Phone IMEI", "hi": "फ़ोन का IMEI", "mr": "फोनचा IMEI", "ta": "தொலைபேசி IMEI"}),
    ("sim_blocked", "📱", {"en": "SIM status", "hi": "SIM की स्थिति", "mr": "SIM ची स्थिती", "ta": "SIM நிலை"}),
    ("force_used", "⚠️", {"en": "Force or threat used", "hi": "बल या धमकी", "mr": "बळ किंवा धमकी", "ta": "பலவந்தம் அல்லது மிரட்டல்"}),
    ("words_or_threats", "💬", {"en": "Words or threats", "hi": "कहे गए शब्द या धमकी", "mr": "बोललेले शब्द किंवा धमकी", "ta": "சொற்கள் அல்லது மிரட்டல்"}),
    ("injury", "🏥", {"en": "Injury", "hi": "चोट", "mr": "दुखापत", "ta": "காயம்"}),
    ("assault_mlc", "🏥", {"en": "Hospital or MLC", "hi": "अस्पताल या MLC", "mr": "रुग्णालय किंवा MLC", "ta": "மருத்துவமனை அல்லது MLC"}),
    ("cyber_amount", "💰", {"en": "Money lost, and the account or UPI ID it went from", "hi": "कितना पैसा गया और किस खाते या UPI ID से", "mr": "गेलेले पैसे आणि कोणत्या खात्यातून किंवा UPI ID वरून", "ta": "இழந்த பணம், அது சென்ற கணக்கு அல்லது UPI ID"}),
    ("transaction_ids", "🧾", {"en": "Transaction ID", "hi": "लेन-देन ID", "mr": "व्यवहार ID", "ta": "பரிவர்த்தனை ID"}),
    ("consumer_company", "🏪", {"en": "Company or seller", "hi": "कंपनी या विक्रेता", "mr": "कंपनी किंवा विक्रेता", "ta": "நிறுவனம் அல்லது விற்பனையாளர்"}),
    ("consumer_order_id", "🧾", {"en": "Order or complaint number", "hi": "ऑर्डर या शिकायत नंबर", "mr": "ऑर्डर किंवा तक्रार क्रमांक", "ta": "ஆர்டர் அல்லது புகார் எண்"}),
    ("harassment_mode", "💬", {"en": "Online or in person", "hi": "ऑनलाइन या आमने-सामने", "mr": "ऑनलाइन किंवा प्रत्यक्ष", "ta": "ஆன்லைன் அல்லது நேரில்"}),
    ("dv_duration", "🗓️", {"en": "How long it has been happening", "hi": "कब से हो रहा है", "mr": "किती काळापासून", "ta": "எவ்வளவு காலமாக"}),
    ("dv_children", "👧", {"en": "Children affected", "hi": "प्रभावित बच्चे", "mr": "प्रभावित मुले", "ta": "பாதிக்கப்பட்ட குழந்தைகள்"}),
    ("posh_employer", "🏢", {"en": "Employer and workplace", "hi": "कंपनी और कार्यस्थल", "mr": "कंपनी आणि कामाचे ठिकाण", "ta": "நிறுவனம், பணியிடம்"}),
    ("posh_role", "🏢", {"en": "Roles at work", "hi": "काम पर पद", "mr": "कामावरील पदे", "ta": "பணியில் பதவிகள்"}),
    ("posh_icc", "🏢", {"en": "Internal complaints committee", "hi": "आंतरिक शिकायत समिति", "mr": "अंतर्गत तक्रार समिती", "ta": "உள் புகார் குழு"}),
    ("witnesses", "👥", {"en": "Witnesses", "hi": "गवाह", "mr": "साक्षीदार", "ta": "சாட்சிகள்"}),
]

SUMMARY_LABELS: dict[str, dict[str, str]] = {
    "when": {"en": "When", "hi": "कब", "mr": "केव्हा", "ta": "எப்போது"},
    "where": {"en": "Where", "hi": "कहाँ", "mr": "कुठे", "ta": "எங்கே"},
    "story": {"en": "What happened", "hi": "क्या हुआ", "mr": "काय झाले", "ta": "என்ன நடந்தது"},
    "place_later": {"en": "To be confirmed at the time of statement", "hi": "बयान के समय बताया जाएगा", "mr": "जबाबाच्या वेळी सांगितले जाईल", "ta": "வாக்குமூலத்தின் போது உறுதி செய்யப்படும்"},
    "type": {"en": "Type", "hi": "प्रकार", "mr": "प्रकार", "ta": "வகை"},
    "files": {"en": "Files added", "hi": "जोड़ी गई फ़ाइलें", "mr": "जोडलेल्या फाइल्स", "ta": "சேர்த்த கோப்புகள்"},
    "you": {"en": "Complainant", "hi": "शिकायतकर्ता", "mr": "तक्रारदार", "ta": "புகார்தாரர்"},
    "address": {"en": "Address", "hi": "पता", "mr": "पत्ता", "ta": "முகவரி"},
    "phone": {"en": "Mobile", "hi": "मोबाइल", "mr": "मोबाईल", "ta": "மொபைல்"},
    "from_profile": {"en": "from your profile", "hi": "आपकी प्रोफ़ाइल से", "mr": "तुमच्या प्रोफाइलमधून", "ta": "உங்கள் சுயவிவரத்திலிருந்து"},
    "sections": {"en": "Law sections suggested", "hi": "सुझाई गई धाराएँ", "mr": "सुचवलेली कलमे", "ta": "பரிந்துரைக்கப்பட்ட பிரிவுகள்"},
    "sections_note": {
        "en": "These are only suggestions. The police officer decides the final sections.",
        "hi": "ये केवल सुझाव हैं। अंतिम धाराएँ पुलिस अधिकारी तय करते हैं।",
        "mr": "हे केवळ सुचवलेले आहे. अंतिम कलमे पोलीस अधिकारी ठरवतात.",
        "ta": "இவை பரிந்துரைகள் மட்டுமே. இறுதிப் பிரிவுகளை காவல் அதிகாரி முடிவு செய்வார்.",
    },
    "yes": {"en": "yes", "hi": "हाँ", "mr": "होय", "ta": "ஆம்"},
    "no": {"en": "no", "hi": "नहीं", "mr": "नाही", "ta": "இல்லை"},
}


def label(key: str, lang: str) -> str:
    names = SUMMARY_LABELS[key]
    return names.get(lang) or names["en"]


def detail_value(slots: dict, slot: str) -> Optional[str]:
    """The answer for a slot, or None when there is nothing to show."""
    v = slots.get(slot)
    if v is None or isinstance(v, (dict, list)):
        return None
    s = str(v).strip()
    if not s or s.upper().startswith("N/A"):
        return None
    if slot == "witnesses":
        more = str(slots.get("witnesses_detail") or "").strip()
        if more and more.lower() not in ("not available right now", "skip", "n/a"):
            s = f"{s}; {more}"
    return s


# Fixed wording of the backup letter, used when the AI cannot write one.
FALLBACK_LETTER: dict[str, dict[str, str]] = {
    "hi": {
        "to": "सेवा में,", "officer": "थाना प्रभारी", "station": "पुलिस थाना", "subject": "विषय: शिकायत",
        "sir": "महोदय / महोदया,", "intro": "मैं नीचे लिखी शिकायत दर्ज कराना चाहता/चाहती हूँ।", "name": "नाम",
        "date_of": "घटना की तारीख", "time_of": "घटना का समय", "place_of": "घटना का स्थान",
        "not_given": "नहीं बताया गया", "no_files": "अभी कोई फ़ाइल नहीं जोड़ी गई",
        "officer_decides": "जाँच अधिकारी तय करेंगे",
        "request": "कृपया मेरी FIR दर्ज करें, उचित कानूनी कार्रवाई करें और BNSS की धारा 173(2) के तहत मुझे FIR की मुफ्त प्रति दें।",
        "faithfully": "भवदीय,", "signature": "हस्ताक्षर", "date": "दिनांक",
        "draft_note": "यह नागरिक का मसौदा है, दर्ज FIR नहीं। इसे नज़दीकी पुलिस थाने में दें। मुफ्त कानूनी सहायता: 15100",
    },
    "mr": {
        "to": "प्रति,", "officer": "पोलीस ठाणे प्रभारी अधिकारी", "station": "पोलीस ठाणे", "subject": "विषय: तक्रार",
        "sir": "महोदय / महोदया,", "intro": "मी खालील तक्रार नोंदवू इच्छितो/इच्छिते.", "name": "नाव",
        "date_of": "घटनेची तारीख", "time_of": "घटनेची वेळ", "place_of": "घटनेचे ठिकाण",
        "not_given": "दिलेले नाही", "no_files": "अद्याप कोणतीही फाइल जोडलेली नाही",
        "officer_decides": "तपास अधिकारी ठरवतील",
        "request": "कृपया माझा FIR नोंदवा, योग्य कायदेशीर कारवाई करा आणि BNSS च्या कलम 173(2) नुसार मला FIR ची मोफत प्रत द्या.",
        "faithfully": "आपला/आपली,", "signature": "स्वाक्षरी", "date": "दिनांक",
        "draft_note": "हा नागरिकाचा मसुदा आहे, नोंदवलेला FIR नाही. तो जवळच्या पोलीस ठाण्यात द्या. मोफत कायदेशीर मदत: 15100",
    },
    "ta": {
        "to": "பெறுநர்,", "officer": "காவல் நிலைய பொறுப்பு அதிகாரி", "station": "காவல் நிலையம்", "subject": "பொருள்: புகார்",
        "sir": "ஐயா / அம்மையீர்,", "intro": "கீழ்க்கண்ட புகாரைப் பதிவு செய்ய விரும்புகிறேன்.", "name": "பெயர்",
        "date_of": "சம்பவம் நடந்த தேதி", "time_of": "சம்பவம் நடந்த நேரம்", "place_of": "சம்பவம் நடந்த இடம்",
        "not_given": "தெரிவிக்கப்படவில்லை", "no_files": "இதுவரை கோப்புகள் இணைக்கப்படவில்லை",
        "officer_decides": "விசாரணை அதிகாரி முடிவு செய்வார்",
        "request": "எனது FIR-ஐப் பதிவு செய்து, உரிய சட்ட நடவடிக்கை எடுத்து, BNSS பிரிவு 173(2)-இன் படி FIR-இன் இலவச நகலை எனக்கு வழங்குமாறு கேட்டுக்கொள்கிறேன்.",
        "faithfully": "இப்படிக்கு,", "signature": "கையொப்பம்", "date": "தேதி",
        "draft_note": "இது குடிமகனின் வரைவு; பதிவு செய்யப்பட்ட FIR அல்ல. அருகிலுள்ள காவல் நிலையத்தில் கொடுக்கவும். இலவச சட்ட உதவி: 15100",
    },
}
