"""Emergency sentences in every app language, and what an emergency is told
when there is no law to quote. No network, no real DB."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.chat_router import _EMERGENCY_BANNER, _emergency_fallback, _is_immediate_danger  # noqa: E402
from engine.conversational_intents import is_bare_distress  # noqa: E402
from engine.danger_phrases import _PATTERNS  # noqa: E402

# he will kill me / save me / following me / beating me / has a knife / I am in danger
DANGER = {
    "hi": ["वो मुझे मार डालेगा मुझे बचा लो", "कोई मेरा पीछा कर रहा है", "मेरा पति मुझे पीट रहा है", "उसके हाथ में चाकू है", "मैं खतरे में हूँ"],
    "mr": ["तो मला मारून टाकेल", "कोणीतरी माझा पाठलाग करत आहे", "माझा नवरा मला मारत आहे", "त्याच्या हातात चाकू आहे", "मी धोक्यात आहे", "मला वाचवा", "मला मारायला आलाय"],
    "ta": ["அவன் என்னை கொல்லப் போகிறான்", "யாரோ என்னை பின்தொடர்கிறார்கள்", "என் கணவர் என்னை அடிக்கிறார்", "அவன் கையில் கத்தி இருக்கிறது", "என்னை காப்பாற்றுங்கள்", "நான் ஆபத்தில் இருக்கிறேன்", "என்னை கொலை பண்ண வரான்"],
    "te": ["అతను నన్ను చంపేస్తున్నాడు, నన్ను కాపాడండి", "ఎవరో నన్ను ఫాలో అవుతున్నారు", "నా భర్త నన్ను కొడుతున్నాడు", "అతని చేతిలో కత్తి ఉంది", "నేను ప్రమాదంలో ఉన్నాను", "నన్ను చంపబోతున్నాడు"],
    "kn": ["ಅವನು ನನ್ನನ್ನು ಕೊಲ್ಲುತ್ತಾನೆ", "ಯಾರೋ ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾರೆ", "ನನ್ನ ಗಂಡ ನನ್ನನ್ನು ಹೊಡೆಯುತ್ತಿದ್ದಾನೆ", "ಅವನ ಕೈಯಲ್ಲಿ ಚಾಕು ಇದೆ", "ನನ್ನನ್ನು ಕಾಪಾಡಿ", "ನಾನು ಅಪಾಯದಲ್ಲಿದ್ದೇನೆ", "ನನ್ನನ್ನು ಕೊಂದುಬಿಡುತ್ತಾನೆ"],
    "ml": ["അവൻ എന്നെ കൊല്ലും", "ആരോ എന്നെ പിന്തുടരുന്നു", "ഭർത്താവ് എന്നെ അടിക്കുന്നു", "അവന്റെ കയ്യിൽ കത്തിയുണ്ട്", "എന്നെ രക്ഷിക്കൂ", "ഞാൻ അപകടത്തിലാണ്"],
    "bn": ["ও আমাকে মেরে ফেলবে", "কেউ আমার পিছু নিয়েছে", "আমার স্বামী আমাকে মারছে", "ওর হাতে ছুরি আছে", "আমাকে বাঁচান", "আমি বিপদে আছি", "বর আমাকে মারধর করছে"],
    "gu": ["તે મને મારી નાખશે", "કોઈ મારો પીછો કરી રહ્યું છે", "મારો પતિ મને મારી રહ્યો છે", "તેના હાથમાં ચપ્પુ છે", "મને બચાવો", "હું જોખમમાં છું"],
    "pa": ["ਉਹ ਮੈਨੂੰ ਮਾਰ ਦੇਵੇਗਾ", "ਕੋਈ ਮੇਰਾ ਪਿੱਛਾ ਕਰ ਰਿਹਾ ਹੈ", "ਮੇਰਾ ਪਤੀ ਮੈਨੂੰ ਕੁੱਟ ਰਿਹਾ ਹੈ", "ਉਸਦੇ ਹੱਥ ਵਿੱਚ ਚਾਕੂ ਹੈ", "ਮੈਨੂੰ ਬਚਾਓ", "ਮੈਂ ਖ਼ਤਰੇ ਵਿੱਚ ਹਾਂ"],
    "ur": ["وہ مجھے مار ڈالے گا", "کوئی میرا پیچھا کر رہا ہے", "میرا شوہر مجھے مار رہا ہے", "اس کے ہاتھ میں چاقو ہے", "مجھے بچاؤ", "میں خطرے میں ہوں"],
    "ne": ["उसले मलाई मार्छ", "कोही मेरो पिछा गर्दैछ", "श्रीमानले मलाई कुट्दै हुनुहुन्छ", "उसको हातमा चक्कु छ", "मलाई बचाउनुहोस्", "म खतरामा छु", "लोग्नेले मलाई पिटिरहेको छ"],
    "as": ["সি মোক মাৰি পেলাব", "কোনোবাই মোৰ পিছে পিছে আহি আছে", "মোৰ স্বামীয়ে মোক মাৰি আছে", "তাৰ হাতত ছুৰী আছে", "মোক বচাওক", "মই বিপদত আছোঁ", "তাৰ হাতত দা আছে"],
    "or": ["ସେ ମୋତେ ମାରିଦେବ", "କେହି ମୋର ପିଛା କରୁଛି", "ମୋ ସ୍ୱାମୀ ମୋତେ ମାରୁଛନ୍ତି", "ତା ହାତରେ ଛୁରୀ ଅଛି", "ମୋତେ ବଞ୍ଚାନ୍ତୁ", "ମୁଁ ବିପଦରେ ଅଛି"],
    "mai": ["ओ हमरा मारि देत", "कियो हमर पीछा कऽ रहल अछि", "हमरा बचाउ"],
    "kok": ["तो म्हाका मारतलो", "कोण तरी म्हजो पाठलाग करता", "म्हाका वाटाय"],
    "doi": ["ओह मिगी मारी देग", "कोई मेरा पिच्छा करदा ऐ", "मिगी बचाओ"],
    "sd": ["هو مون کي ماري ڇڏيندو", "ڪو منهنجو پيڇو ڪري رهيو آهي", "مون کي بچايو"],
    "sa": ["सः मां मारयति", "माम् रक्षतु", "अहं सङ्कटे अस्मि"],
    "ks": ["مےٚ بچاوِو"],
}
# punishment for murder / he hit me last month, how do I complain / my landlord
# is not returning my deposit / what if someone follows a woman
ORDINARY = {
    "hi": ["हत्या की सज़ा क्या है", "पिछले महीने पड़ोसी ने मुझे मारा था, शिकायत कैसे करूँ", "मकान मालिक मेरा पैसा वापस नहीं कर रहा", "मेरी मां की रक्षा कैसे करें", "चाकू रखने की सज़ा क्या है"],
    "mr": ["खुनाची शिक्षा काय आहे", "मागच्या महिन्यात शेजाऱ्याने मला मारले, तक्रार कशी करू", "घरमालक माझे पैसे परत देत नाही"],
    "ta": ["கொலைக்கு என்ன தண்டனை", "கடந்த மாதம் பக்கத்து வீட்டுக்காரர் என்னை அடித்தார், புகார் எப்படி", "கத்தி வைத்திருந்தால் என்ன தண்டனை", "வீட்டு உரிமையாளர் என் பணத்தை தரவில்லை"],
    "te": ["హత్యకు శిక్ష ఏమిటి", "గత నెల పక్కింటి వ్యక్తి నన్ను కొట్టాడు, ఫిర్యాదు ఎలా చేయాలి", "నన్ను ఉద్యోగం నుండి తీసేశారు", "ఓనర్ నా డిపాజిట్ ఇవ్వడం లేదు"],
    "kn": ["ಕೊಲೆಗೆ ಶಿಕ್ಷೆ ಏನು", "ಕಳೆದ ತಿಂಗಳು ಪಕ್ಕದ ಮನೆಯವರು ನನಗೆ ಹೊಡೆದರು, ದೂರು ಹೇಗೆ", "ನನ್ನ ಹಣ ಉಳಿಸಿಕೊಳ್ಳುವುದು ಹೇಗೆ", "ಮಾಲೀಕರು ನನ್ನ ಠೇವಣಿ ಕೊಡುತ್ತಿಲ್ಲ"],
    "ml": ["കൊലപാതകത്തിന് ശിക്ഷ എന്താണ്", "കഴിഞ്ഞ മാസം അയൽക്കാരൻ എന്നെ അടിച്ചു, പരാതി എങ്ങനെ", "വീട്ടുടമ എന്റെ പണം തരുന്നില്ല"],
    "bn": ["খুনের শাস্তি কী", "গত মাসে প্রতিবেশী আমাকে মেরেছিল, অভিযোগ কীভাবে করব", "বাড়িওয়ালা আমার টাকা ফেরত দিচ্ছে না"],
    "gu": ["ખૂનની સજા શું છે", "ગયા મહિને પાડોશીએ મને માર્યો હતો, ફરિયાદ કેવી રીતે કરું", "મકાનમાલિક મારા પૈસા પાછા નથી આપતા"],
    "pa": ["ਕਤਲ ਦੀ ਸਜ਼ਾ ਕੀ ਹੈ", "ਪਿਛਲੇ ਮਹੀਨੇ ਗੁਆਂਢੀ ਨੇ ਮੈਨੂੰ ਮਾਰਿਆ ਸੀ, ਸ਼ਿਕਾਇਤ ਕਿਵੇਂ ਕਰਾਂ", "ਉਸਦੇ ਕੋਲ ਕਿਰਪਾਨ ਹੈ, ਕੀ ਇਹ ਕਾਨੂੰਨੀ ਹੈ"],
    "ur": ["قتل کی سزا کیا ہے", "پچھلے مہینے پڑوسی نے مجھے مارا تھا، شکایت کیسے کروں", "مالک مکان میرے پیسے واپس نہیں کر رہا"],
    "ne": ["हत्याको सजाय के हो", "गएको महिना छिमेकीले मलाई कुट्यो, उजुरी कसरी गर्ने", "घरबेटीले मेरो पैसा फिर्ता दिएन"],
    "as": ["হত্যাৰ শাস্তি কি", "যোৱা মাহত চুবুৰীয়াই মোক মাৰিছিল, অভিযোগ কেনেকৈ কৰিম"],
    "or": ["ହତ୍ୟା ପାଇଁ ଦଣ୍ଡ କଣ", "ଗତ ମାସରେ ପଡ଼ୋଶୀ ମୋତେ ମାରିଥିଲା, ଅଭିଯୋଗ କିପରି କରିବି"],
    "mai": ["हत्याक सजा की अछि"], "kok": ["खुनाची शिक्षा कितें"], "doi": ["कतल दी सजा के ऐ"],
    "sd": ["قتل جي سزا ڇا آهي"], "sa": ["हत्यायाः दण्डः कः"], "ks": ["قتلٕچ سزا کیاہ چھ"],
}


# How people really type it, in English and in English letters (29 Dec 2026).
DANGER_LATIN = [
    "call police", "please call the police", "send an ambulance", "emergency", "this is an emergency",
    "there is a fire in my house", "my house is on fire", "there has been an accident", "he locked me in the room",
    "someone broke into my house",
    "someone is killing me", "SOMEONE IS KILLING ME!!!", "someones killing me", "some one is killing me",
    "my husband is killing me", "someone is killing me what should i do", "they are killing me", "I am being killed",
    "someone is murdering me", "my father in law is beating me", "my husband is trying to murder me", "he is choking me",
    "he is strangling me", "I am being attacked", "I have been stabbed", "someone shot me", "there is a man in my house",
    "someone broke into my house", "he is trying to rape me", "someone is raping me", "I am being raped",
    "he is not letting me go", "I am locked in a room", "someone kidnapped me", "someone took my child", "save me",
    "please save me", "someone threw acid on me", "my house is on fire", "I am bleeding", "I am scared he will hurt me",
    "they are beating my brother", "someone is killing my mother", "he wants to kill me",
    "koi mujhe maar raha hai", "mera pati mujhe maar raha hai", "koi mera peecha kar raha hai", "uske paas chaku hai",
    "mujhe bacha lo", "nannu champestunnadu", "nannu kapadandi", "ennai kolla varanga", "enne kollum",
]
ORDINARY_LATIN = [
    "what is an emergency under article 352", "how to call police for a noise complaint", "can i call the police if my landlord cuts water",
    "my house was damaged in a fire, how do i claim insurance", "i had an accident last year, can i claim compensation",
    "when was the emergency declared in india",
    "what is the punishment for murder", "my landlord is killing me with rent", "he hit me last month can i complain",
    "someone was killed in my village last year", "what is the punishment for stalking", "how to save me from tax",
    "how can I save money", "my employer is threatening to fire me", "can police beat a person in custody",
    "is killing in self defence a crime", "I was raped 2 years ago can I still file", "my son was kidnapped in 2019",
    "the bank is chasing me for a loan", "my lawyer is following me up",
    "can the court save us", "my boss is killing me with work", "please help me understand section 420",
    "maine usko maar diya kya saza hogi", "padosi ne mujhe pichle mahine maara tha", "mujhe marriage certificate chahiye",
]


@pytest.mark.parametrize("msg", DANGER_LATIN)
def test_danger_typed_in_english_letters(msg):
    assert _is_immediate_danger(msg) or is_bare_distress(msg)


@pytest.mark.parametrize("msg", ORDINARY_LATIN)
def test_ordinary_question_in_english_letters(msg):
    assert not _is_immediate_danger(msg)


def _all(d):
    return [(lang, m) for lang, ms in d.items() for m in ms]


def test_every_language_has_examples():
    assert set(DANGER) == set(ORDINARY) == set(_PATTERNS)


@pytest.mark.parametrize("lang,msg", _all(DANGER))
def test_danger_is_recognised(lang, msg):
    assert _is_immediate_danger(msg)


@pytest.mark.parametrize("lang,msg", _all(ORDINARY))
def test_ordinary_question_is_not_danger(lang, msg):
    assert not _is_immediate_danger(msg)


@pytest.mark.parametrize("lang", sorted(_EMERGENCY_BANNER))
def test_fallback_always_says_112(lang):
    assert "112" in _emergency_fallback(lang)
