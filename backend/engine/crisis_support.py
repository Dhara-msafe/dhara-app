"""A caring reply for someone who says they may end their life or hurt themselves.

The reply is fixed text: no AI writes it, it needs no quota, and it names the
two numbers that help: 14416 (Tele-MANAS, the Government of India's free
mental health helpline, open 24x7: mohfw.gov.in, PIB release 2022057) and 112.

The sentences need the speaker in them ("I want to die"), so "what is the
punishment for abetment of suicide" and "he threatens to commit suicide" stay
ordinary questions. When a message also asks a legal question, the caller puts
this reply above the answer instead of replacing it.

Written by the developer, not by native speakers: every language other than
English is pending a native check.
"""
import re

from engine.danger_phrases import _norm as _same_letters

TELE_MANAS = "14416"


def _norm(text: str) -> str:
    return _same_letters(text).replace("ँ", "ं")   # हूँ and हूं are the same word


_SELF_EN = r"(kill|killing|hang|hanging|harm|harming|hurt|hurting|cut|cutting|burn|burning|drown|drowning|poison|poisoning|shoot|shooting|end|ending) (myself|my self)"
_END_EN = r"(end|ending|take|taking|finish|finishing) (my (own )?life|it all)"
_WANT_EN = r"(want|wanna|wish|going|gonna|planning|plan|about|ready|decided|thinking|think|thought|thoughts|feel|feeling|trying|tried|need|will|might|may|should|could|have to|keep)"

_LATIN = [
    rf"\b(i|i'm|im|i'll|i've|me|my)\b.{{0,40}}?\b{_WANT_EN}\b.{{0,25}}?\b({_SELF_EN}|{_END_EN}|(commit|committing|attempt|attempting) suicide|suicide)\b",
    rf"^\W*{_WANT_EN} (to |of |about )?({_SELF_EN}|{_END_EN}|commit suicide|die)\b",
    r"\b(i|i'm|im)( just| really| only)? (want|wanna|wish|going|gonna|ready|prefer)( to| i could| i can)?( just)? die\b(?! (without|with a) (a )?will)",
    r"\bi( just| really)? wish i (was|were) (dead|never born)\b",
    r"\bi('m| am| feel| have been| have become)( feeling| so| very| really)* suicidal\b", r"\bsuicidal thoughts\b",
    r"\bi (do not|don't|dont|no longer)( even| really)? (want to|wanna|wish to|feel like) (live|living|be alive|exist|wake up)\b",
    r"\b(i have |i've |there is |there's )?(no|nothing) (reason|point|left)?( to| in| for)? ?(live|living)( for| anymore)?\b(?=.{0,15}$)",
    r"\bi('d| would)? (be |am )?better off dead\b", r"\bi can('t|not| not)? (go on|live)( living)?( like this)?( anymore| any more| any longer)\b",
    # Hindi, Marathi and others typed in English letters
    r"\b(marna|mar jana|mar jaana|suicide karna|khudkushi karna|khudkhushi karna|aatmahatya karna|jaan dena) (chaht[ai]|chah rah[ai])\b(?=.{0,6}\b(hu|hun|hoon|hoo|hu+n?)\b)",
    r"\b(main|mai|mein|mujhe|mera|meri)\b.{0,25}?\b(marna (chaht[ai]|hai)|mar jau?n?g?[ai]?|mar jana|suicide kar\w*|khudkushi kar\w*|aatmahatya kar\w*|jeene ka man nah\w+)\b",
    r"\bj[ie]+na nah?i+n? (chaht[ai]|hai)\b", r"\b(apni|apna) (jaan|jan|jeevan) (de|le|khatam)\b.{0,6}?\b(du|dun|dunga|dungi|lu|lun|lunga|lungi|doon\w*|loon\w*|dena|lena|kar)\b",
    r"\bkhud ko (khatam|khatm|maar|mar)\b", r"\bmala (marayche|maraycha|jagayche nahi|jagaycha nahi)\b",
    r"\bnaku (chavalani|chachipovalani|bathakalani ledu)\b", r"\b(naan|nan|enakku) .{0,12}?(saaga|saga|saganum|thar?kolai)\b",
]

_NATIVE = [
    # Hindi
    "(मरना|मर जाना|जान देना|आत्महत्या करना|खुदकुशी करना|सुसाइड करना) (चाहता|चाहती|चाह रहा|चाह रही) हूं",
    "(मैं|मुझे|मेरा|मेरी).{0,25}?(मरना है|मर जाऊं|मर जाना|आत्महत्या कर|खुदकुशी कर|सुसाइड कर|जीने का मन नहीं|जीना नहीं)",
    "जीना नहीं (चाहता|चाहती) हूं", "जीना नहीं (चाहता|चाहती)[ ।.!]*$",
    "अपनी जान (दे|ले) (दूं|लूं|रहा हूं|रही हूं)", "खुद को (खत्म|मार) (कर|लूं|डालूं|लेना)",
    # Marathi
    "मला (मरायचे|मरायचं|मरावेसे|मरावंसं|जगायचे नाही|जगायचं नाही|जगावेसे वाटत नाही|आत्महत्या कर)",
    "मी .{0,12}?(आत्महत्या कर|जीव दे|जीव संपव|स्वतःला संपव)",
    # Nepali
    "(म|मलाई) .{0,12}?(मर्न चाहन्छु|मर्न मन|आत्महत्या गर्न|बाँच्न मन छैन|बाँच्न चाहन्न)",
    # Tamil
    "(நான்|எனக்கு|என்னை).{0,20}?(சாக வேண்டும்|சாகணும்|சாகப் போகிறேன்|தற்கொலை செய்|வாழ விருப்பமில்லை|வாழ பிடிக்கவில்லை)",
    "தற்கொலை செய்து ?கொள்ள(ப் போகிறேன்| வேண்டும்| போறேன்)", "சாக வேண்டும் போல்",
    # Telugu
    "(నేను|నాకు|నా).{0,20}?(చనిపోవాలని|చావాలని|చచ్చిపోవాలని|ఆత్మహత్య చేసు|బతకాలని లేదు|బ్రతకాలని లేదు)",
    # Bengali
    "(আমি|আমার).{0,20}?(মরতে চাই|মরে যেতে চাই|আত্মহত্যা কর|বাঁচতে চাই না|বাঁচতে ইচ্ছে করে না)",
    # Gujarati
    "(હું|મારે|મને).{0,20}?(મરવું છે|મરી જવું|આત્મહત્યા કર|જીવવું નથી|મરવા માંગુ)",
    # Kannada
    "(ನಾನು|ನನಗೆ).{0,20}?(ಸಾಯಬೇಕು|ಸಾಯಲು|ಆತ್ಮಹತ್ಯೆ ಮಾಡಿ|ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ|ಬದುಕುವುದು ಬೇಡ)",
    # Malayalam
    "(ഞാൻ|എനിക്ക്|എനിക്കു).{0,20}?(മരിക്കണം|ചാകണം|ആത്മഹത്യ ചെയ്യ|ജീവിക്കണ്ട|ജീവിക്കേണ്ട|ജീവിക്കാൻ വയ്യ)",
    # Punjabi
    "(ਮੈਂ|ਮੈਨੂੰ|ਮੇਰਾ).{0,20}?(ਮਰਨਾ ਚਾਹੁੰਦ|ਮਰ ਜਾਣਾ|ਖੁਦਕੁਸ਼ੀ ਕਰ|ਖ਼ੁਦਕੁਸ਼ੀ ਕਰ|ਜੀਣਾ ਨਹੀਂ)",
    # Urdu
    "(میں|مجھے|میرا).{0,20}?(مرنا چاہت|مر جانا|خودکشی کر|جینا نہیں|جینے کا دل نہیں)",
    # Odia, Assamese
    "(ମୁଁ|ମୋର|ମୋତେ).{0,20}?(ମରିବାକୁ ଚାହେଁ|ମରିବାକୁ ଚାହୁଁ|ଆତ୍ମହତ୍ୟା କରି|ବଞ୍ଚିବାକୁ ଇଚ୍ଛା ନାହିଁ)",
    "(মই|মোৰ).{0,20}?(মৰিব খোজো|মৰিবলৈ মন|আত্মহত্যা কৰি|জীয়াই থাকিব নোখোজো)",
]
_LATIN_RE = re.compile("|".join(_LATIN), re.I)
_NATIVE_RE = re.compile("|".join(_norm(p) for p in _NATIVE))

# Someone else said it, or it is what somebody was told: a legal question
# (abetment, threats), not the speaker's own wish.
_NOT_THE_SPEAKER = re.compile(
    r"\b(told|asked|tells|asks|telling|asking) me to\b|\b(if|when) (someone|somebody|a person) (says?|wants?|tries)\b"
    r"|\b(he|she|they|who) (says?|said|threatens?|threatened) (that )?(\"|')?i (will|want|am)\b", re.I)

_LEGAL = re.compile(
    r"\b(law|laws|legal|legally|section|ipc|bns|punishments?|punishable|crime|offence|offense|police|case|court|fir|complaint|lawyer|advocate|rights?|abet\w*|jail|arrest\w*|divorce|property|kanoon|kanun|dhara \d+|shikayat)\b"
    r"|कानून|क़ानून|धारा|पुलिस|केस|कोर्ट|अदालत|शिकायत|कायदा|कलम|पोलीस|तक्रार|சட்ட|பொலிஸ்|போலீஸ்|காவல்|வழக்கு|புகார்|చట్ట|పోలీసు|కేసు|আইন|পুলিশ|মামলা", re.I)


def is_self_harm(text: str) -> bool:
    """True when the person says, about themselves, that they want to die or
    to hurt themselves. Checked in every language, whatever the app is set to."""
    t = re.sub(r"[\s,،]+", " ", _norm(text or "")).replace("’", "'")
    if _NATIVE_RE.search(t):
        return True
    return bool(_LATIN_RE.search(t)) and not _NOT_THE_SPEAKER.search(t)


def asks_about_law(text: str) -> bool:
    return bool(_LEGAL.search(text or ""))


CRISIS_REPLY = {
    "en": (
        "I'm really sorry you are going through this. You don't have to face it alone. 🙏\n\n"
        "Please talk to someone now:\n"
        "• 14416: Tele-MANAS, the government's free mental health helpline, open day and night (or 1800 89 14416)\n"
        "• 112: if you have hurt yourself, or feel you might do it now\n\n"
        "If you can, stay near someone you trust, and keep away from anything you could hurt yourself with.\n\n"
        "When you feel ready, you can ask me about your legal problem."
    ),
    "hi": (
        "मुझे बहुत दुख है कि आप इतनी मुश्किल से गुज़र रहे हैं। आपको यह अकेले नहीं सहना है। 🙏\n\n"
        "कृपया अभी किसी से बात करें:\n"
        "• 14416: टेली-मानस, सरकार की मुफ़्त मानसिक स्वास्थ्य हेल्पलाइन, दिन-रात खुली (या 1800 89 14416)\n"
        "• 112: अगर आपने खुद को चोट पहुँचाई है, या लगता है कि अभी पहुँचा सकते हैं\n\n"
        "हो सके तो किसी भरोसेमंद व्यक्ति के पास रहें, और ऐसी हर चीज़ से दूर रहें जिससे आपको चोट लग सकती है।\n\n"
        "जब आप तैयार हों, तब अपनी कानूनी परेशानी के बारे में मुझसे पूछ सकते हैं।"
    ),
    "mr": (
        "तुम्ही इतक्या कठीण काळातून जात आहात, याचे मला खूप वाईट वाटते. तुम्हाला हे एकट्याने सहन करायचे नाही. 🙏\n\n"
        "कृपया आत्ताच कोणाशी तरी बोला:\n"
        "• 14416: टेली-मानस, सरकारची मोफत मानसिक आरोग्य हेल्पलाइन, दिवसरात्र सुरू (किंवा 1800 89 14416)\n"
        "• 112: तुम्ही स्वतःला इजा केली असेल, किंवा आत्ता कराल असे वाटत असेल तर\n\n"
        "शक्य असल्यास विश्वासू व्यक्तीजवळ राहा, आणि ज्याने इजा होऊ शकते अशा वस्तूंपासून दूर राहा.\n\n"
        "तुम्ही तयार असाल तेव्हा तुमच्या कायदेशीर अडचणीबद्दल मला विचारू शकता."
    ),
    "ta": (
        "நீங்கள் இவ்வளவு கஷ்டப்படுவது எனக்கு மிகவும் வருத்தமாக இருக்கிறது. இதை நீங்கள் தனியாகத் தாங்க வேண்டியதில்லை. 🙏\n\n"
        "தயவுசெய்து இப்போதே யாரிடமாவது பேசுங்கள்:\n"
        "• 14416: டெலி-மானஸ், அரசின் இலவச மனநல உதவி எண், இரவும் பகலும் செயல்படும் (அல்லது 1800 89 14416)\n"
        "• 112: உங்களை நீங்களே காயப்படுத்தியிருந்தால், அல்லது இப்போது அப்படிச் செய்துவிடுவீர்கள் என்று தோன்றினால்\n\n"
        "முடிந்தால் நம்பிக்கையான ஒருவருடன் இருங்கள், காயப்படுத்தக்கூடிய பொருட்களிலிருந்து விலகி இருங்கள்.\n\n"
        "நீங்கள் தயாரானதும் உங்கள் சட்டப் பிரச்சினை பற்றி என்னிடம் கேட்கலாம்."
    ),
    "te": (
        "మీరు ఇంత కష్టంలో ఉన్నందుకు నాకు చాలా బాధగా ఉంది. దీన్ని మీరు ఒంటరిగా ఎదుర్కోవాల్సిన అవసరం లేదు. 🙏\n\n"
        "దయచేసి ఇప్పుడే ఎవరితోనైనా మాట్లాడండి:\n"
        "• 14416: టెలి-మానస్, ప్రభుత్వ ఉచిత మానసిక ఆరోగ్య హెల్ప్‌లైన్, పగలు రాత్రి అందుబాటులో ఉంటుంది (లేదా 1800 89 14416)\n"
        "• 112: మీరు గాయపరుచుకుని ఉంటే, లేదా ఇప్పుడే అలా చేస్తారేమో అనిపిస్తే\n\n"
        "వీలైతే మీరు నమ్మే వ్యక్తి దగ్గర ఉండండి, గాయపరిచే వస్తువులకు దూరంగా ఉండండి.\n\n"
        "మీరు సిద్ధంగా ఉన్నప్పుడు మీ చట్టపరమైన సమస్య గురించి నన్ను అడగవచ్చు."
    ),
    "bn": (
        "আপনি এত কষ্টের মধ্যে আছেন জেনে আমি খুব দুঃখিত। আপনাকে একা এটা সহ্য করতে হবে না। 🙏\n\n"
        "দয়া করে এখনই কারও সঙ্গে কথা বলুন:\n"
        "• 14416: টেলি-মানস, সরকারের বিনামূল্যের মানসিক স্বাস্থ্য হেল্পলাইন, দিনরাত খোলা (বা 1800 89 14416)\n"
        "• 112: যদি নিজেকে আঘাত করে থাকেন, বা মনে হয় এখনই করে ফেলতে পারেন\n\n"
        "পারলে বিশ্বাসের কারও কাছে থাকুন, আর যা দিয়ে আঘাত লাগতে পারে তা থেকে দূরে থাকুন।\n\n"
        "আপনি প্রস্তুত হলে আপনার আইনি সমস্যার কথা আমাকে জিজ্ঞাসা করতে পারেন।"
    ),
    "gu": (
        "તમે આટલી મુશ્કેલીમાંથી પસાર થઈ રહ્યા છો તે જાણીને મને ખૂબ દુઃખ થાય છે. તમારે આ એકલા સહન કરવાનું નથી. 🙏\n\n"
        "કૃપા કરીને હમણાં જ કોઈની સાથે વાત કરો:\n"
        "• 14416: ટેલી-માનસ, સરકારની મફત માનસિક સ્વાસ્થ્ય હેલ્પલાઇન, દિવસ-રાત ચાલુ (અથવા 1800 89 14416)\n"
        "• 112: જો તમે પોતાને ઈજા પહોંચાડી હોય, અથવા લાગે કે હમણાં પહોંચાડી શકો છો\n\n"
        "બને તો વિશ્વાસુ વ્યક્તિની પાસે રહો, અને ઈજા થઈ શકે તેવી વસ્તુઓથી દૂર રહો.\n\n"
        "તમે તૈયાર હો ત્યારે તમારી કાનૂની મુશ્કેલી વિશે મને પૂછી શકો છો."
    ),
    "kn": (
        "ನೀವು ಇಷ್ಟು ಕಷ್ಟದಲ್ಲಿರುವುದು ನನಗೆ ತುಂಬಾ ದುಃಖ ತಂದಿದೆ. ಇದನ್ನು ನೀವು ಒಬ್ಬರೇ ಎದುರಿಸಬೇಕಾಗಿಲ್ಲ. 🙏\n\n"
        "ದಯವಿಟ್ಟು ಈಗಲೇ ಯಾರೊಂದಿಗಾದರೂ ಮಾತನಾಡಿ:\n"
        "• 14416: ಟೆಲಿ-ಮಾನಸ್, ಸರ್ಕಾರದ ಉಚಿತ ಮಾನಸಿಕ ಆರೋಗ್ಯ ಸಹಾಯವಾಣಿ, ಹಗಲು ರಾತ್ರಿ ಲಭ್ಯ (ಅಥವಾ 1800 89 14416)\n"
        "• 112: ನೀವು ಗಾಯ ಮಾಡಿಕೊಂಡಿದ್ದರೆ, ಅಥವಾ ಈಗಲೇ ಹಾಗೆ ಮಾಡಬಹುದು ಎನಿಸಿದರೆ\n\n"
        "ಸಾಧ್ಯವಾದರೆ ನೀವು ನಂಬುವವರ ಜೊತೆ ಇರಿ, ಗಾಯ ಮಾಡಬಹುದಾದ ವಸ್ತುಗಳಿಂದ ದೂರವಿರಿ.\n\n"
        "ನೀವು ಸಿದ್ಧರಾದಾಗ ನಿಮ್ಮ ಕಾನೂನು ಸಮಸ್ಯೆಯ ಬಗ್ಗೆ ನನ್ನನ್ನು ಕೇಳಬಹುದು."
    ),
    "ml": (
        "നിങ്ങൾ ഇത്രയും വിഷമത്തിലൂടെ കടന്നുപോകുന്നതിൽ എനിക്ക് വളരെ സങ്കടമുണ്ട്. ഇത് നിങ്ങൾ ഒറ്റയ്ക്ക് നേരിടേണ്ടതില്ല. 🙏\n\n"
        "ദയവായി ഇപ്പോൾത്തന്നെ ആരോടെങ്കിലും സംസാരിക്കൂ:\n"
        "• 14416: ടെലി-മാനസ്, സർക്കാരിന്റെ സൗജന്യ മാനസികാരോഗ്യ ഹെൽപ്പ്‌ലൈൻ, രാവും പകലും ലഭ്യം (അല്ലെങ്കിൽ 1800 89 14416)\n"
        "• 112: നിങ്ങൾ സ്വയം മുറിവേൽപ്പിച്ചിട്ടുണ്ടെങ്കിൽ, അല്ലെങ്കിൽ ഇപ്പോൾ അങ്ങനെ ചെയ്തേക്കുമെന്ന് തോന്നുന്നെങ്കിൽ\n\n"
        "കഴിയുമെങ്കിൽ വിശ്വാസമുള്ള ഒരാളുടെ അടുത്ത് ഇരിക്കൂ, മുറിവേൽപ്പിക്കാവുന്ന സാധനങ്ങളിൽ നിന്ന് അകന്നു നിൽക്കൂ.\n\n"
        "നിങ്ങൾ തയ്യാറാകുമ്പോൾ നിങ്ങളുടെ നിയമപ്രശ്നത്തെക്കുറിച്ച് എന്നോട് ചോദിക്കാം."
    ),
    "pa": (
        "ਮੈਨੂੰ ਬਹੁਤ ਦੁੱਖ ਹੈ ਕਿ ਤੁਸੀਂ ਇੰਨੀ ਮੁਸ਼ਕਲ ਵਿੱਚੋਂ ਲੰਘ ਰਹੇ ਹੋ। ਤੁਹਾਨੂੰ ਇਹ ਇਕੱਲੇ ਨਹੀਂ ਸਹਿਣਾ ਪਵੇਗਾ। 🙏\n\n"
        "ਕਿਰਪਾ ਕਰਕੇ ਹੁਣੇ ਕਿਸੇ ਨਾਲ ਗੱਲ ਕਰੋ:\n"
        "• 14416: ਟੈਲੀ-ਮਾਨਸ, ਸਰਕਾਰ ਦੀ ਮੁਫ਼ਤ ਮਾਨਸਿਕ ਸਿਹਤ ਹੈਲਪਲਾਈਨ, ਦਿਨ-ਰਾਤ ਖੁੱਲ੍ਹੀ (ਜਾਂ 1800 89 14416)\n"
        "• 112: ਜੇ ਤੁਸੀਂ ਆਪਣੇ ਆਪ ਨੂੰ ਸੱਟ ਮਾਰੀ ਹੈ, ਜਾਂ ਲੱਗਦਾ ਹੈ ਕਿ ਹੁਣੇ ਮਾਰ ਸਕਦੇ ਹੋ\n\n"
        "ਹੋ ਸਕੇ ਤਾਂ ਕਿਸੇ ਭਰੋਸੇਯੋਗ ਵਿਅਕਤੀ ਕੋਲ ਰਹੋ, ਅਤੇ ਸੱਟ ਲੱਗ ਸਕਣ ਵਾਲੀਆਂ ਚੀਜ਼ਾਂ ਤੋਂ ਦੂਰ ਰਹੋ।\n\n"
        "ਜਦੋਂ ਤੁਸੀਂ ਤਿਆਰ ਹੋਵੋ, ਆਪਣੀ ਕਾਨੂੰਨੀ ਮੁਸ਼ਕਲ ਬਾਰੇ ਮੈਨੂੰ ਪੁੱਛ ਸਕਦੇ ਹੋ।"
    ),
    "ur": (
        "مجھے بہت افسوس ہے کہ آپ اتنی مشکل سے گزر رہے ہیں۔ آپ کو یہ اکیلے نہیں سہنا ہے۔ 🙏\n\n"
        "براہِ کرم ابھی کسی سے بات کریں:\n"
        "• 14416: ٹیلی مانس، حکومت کی مفت ذہنی صحت ہیلپ لائن، دن رات کھلی (یا 1800 89 14416)\n"
        "• 112: اگر آپ نے خود کو چوٹ پہنچائی ہے، یا لگتا ہے کہ ابھی پہنچا سکتے ہیں\n\n"
        "ہو سکے تو کسی بھروسے والے شخص کے پاس رہیں، اور ایسی چیزوں سے دور رہیں جن سے چوٹ لگ سکتی ہے۔\n\n"
        "جب آپ تیار ہوں تو اپنے قانونی مسئلے کے بارے میں مجھ سے پوچھ سکتے ہیں۔"
    ),
    "ne": (
        "तपाईं यति गाह्रो अवस्थाबाट गुज्रिरहनुभएकोमा मलाई धेरै दुःख लागेको छ। यो तपाईंले एक्लै सहनु पर्दैन। 🙏\n\n"
        "कृपया अहिले नै कसैसँग कुरा गर्नुहोस्:\n"
        "• 14416: टेली-मानस, सरकारको निःशुल्क मानसिक स्वास्थ्य हेल्पलाइन, दिनरात खुला (वा 1800 89 14416)\n"
        "• 112: तपाईंले आफूलाई चोट पुर्‍याउनुभएको छ, वा अहिले पुर्‍याउन सक्छु जस्तो लाग्छ भने\n\n"
        "सके विश्वास लाग्ने मान्छेको नजिक बस्नुहोस्, र चोट लाग्न सक्ने चीजबाट टाढा रहनुहोस्।\n\n"
        "तयार भएपछि आफ्नो कानुनी समस्याबारे मलाई सोध्न सक्नुहुन्छ।"
    ),
    "as": (
        "আপুনি ইমান কষ্টৰ মাজেৰে গৈ আছে জানি মই বৰ দুখিত। এইটো আপুনি অকলে সহিব নালাগে। 🙏\n\n"
        "অনুগ্ৰহ কৰি এতিয়াই কাৰোবাৰ সৈতে কথা পাতক:\n"
        "• 14416: টেলি-মানস, চৰকাৰৰ বিনামূলীয়া মানসিক স্বাস্থ্য হেল্পলাইন, দিনে-ৰাতিয়ে খোলা (বা 1800 89 14416)\n"
        "• 112: যদি আপুনি নিজকে আঘাত কৰিছে, বা এতিয়াই কৰিব পাৰে যেন লাগিছে\n\n"
        "পাৰিলে বিশ্বাসী কাৰোবাৰ ওচৰত থাকক, আৰু আঘাত লাগিব পৰা বস্তুৰ পৰা আঁতৰত থাকক।\n\n"
        "আপুনি সাজু হ'লে আপোনাৰ আইনী সমস্যাৰ বিষয়ে মোক সুধিব পাৰে।"
    ),
    "or": (
        "ଆପଣ ଏତେ କଷ୍ଟ ଦେଇ ଯାଉଛନ୍ତି ବୋଲି ମୁଁ ବହୁତ ଦୁଃଖିତ। ଆପଣଙ୍କୁ ଏହା ଏକା ସହିବାକୁ ପଡ଼ିବ ନାହିଁ। 🙏\n\n"
        "ଦୟାକରି ଏବେ ହିଁ କାହା ସହ କଥା ହୁଅନ୍ତୁ:\n"
        "• 14416: ଟେଲି-ମାନସ, ସରକାରଙ୍କ ମାଗଣା ମାନସିକ ସ୍ୱାସ୍ଥ୍ୟ ହେଲ୍ପଲାଇନ, ଦିନରାତି ଖୋଲା (କିମ୍ବା 1800 89 14416)\n"
        "• 112: ଯଦି ଆପଣ ନିଜକୁ ଆଘାତ କରିଛନ୍ତି, କିମ୍ବା ଏବେ କରିପାରନ୍ତି ବୋଲି ଲାଗୁଛି\n\n"
        "ସମ୍ଭବ ହେଲେ ବିଶ୍ୱାସୀ ଲୋକଙ୍କ ପାଖରେ ରୁହନ୍ତୁ, ଆଘାତ ଲାଗିପାରୁଥିବା ଜିନିଷଠାରୁ ଦୂରରେ ରୁହନ୍ତୁ।\n\n"
        "ଆପଣ ପ୍ରସ୍ତୁତ ହେଲେ ଆପଣଙ୍କ ଆଇନଗତ ସମସ୍ୟା ବିଷୟରେ ମୋତେ ପଚାରିପାରିବେ।"
    ),
}
# No guessed wording for these: the nearest language most readers know.
_NEAREST = {"mai": "hi", "doi": "hi", "brx": "hi", "sa": "hi", "kok": "mr", "ks": "ur", "sd": "ur"}


def crisis_reply(language: str) -> str:
    return CRISIS_REPLY.get(_NEAREST.get(language, language), CRISIS_REPLY["en"])
