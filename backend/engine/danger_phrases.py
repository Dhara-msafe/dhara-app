"""Emergency sentences and the 112 line in every app language.

English, Hindi, Marathi and Tamil also have older patterns in
api/chat_router.py; this module adds to them. Each pattern needs the speaker
in it ("... me") and something happening now or about to ("is beating",
"will kill"), a weapon in someone's hand, or "I am in danger". So "what is the
punishment for murder" and "he hit me last month" stay ordinary questions.

A wrong match only puts the 112 line above an answer. A missed one can leave a
person in danger with "consult an advocate". When in doubt, match.

Written by the developer, not by native speakers: REVIEW_STATUS says so, and a
native speaker's corrections go straight into the lists below.
"""
import re
import unicodedata

# Chosen by the developer from least to most certain. "low" needs a native
# speaker first. Bodo, Manipuri and Santali are hidden in the app and have no
# patterns: guessing there would be worse than saying so.
REVIEW_STATUS = {
    **{c: "pending_native_review" for c in ("hi", "te", "ta", "kn", "ml", "mr", "bn", "gu", "pa", "ur", "ne", "as", "or")},
    **{c: "pending_native_review_low" for c in ("mai", "kok", "doi", "sd", "sa", "ks")},
}

_GAP = r".{0,25}?"      # "me, my husband, ... is beating"
_NEAR = r".{0,10}?"     # "in his hand a big knife"

# English (29 Dec 2026): "someone is killing me" was missed, because the older
# patterns ask for "kill me" or "going to kill me". Someone else can be the
# victim too ("they are beating my son"). A finished event asked about as a
# legal question ("he hit me last month") stays ordinary.
_WHO_EN = r"(he|she|they|someone|somebody|some ?one|people|men|a (man|woman|guy|boy|gang|stranger)|(my|the) [a-z-]+( [a-z-]+)?)"
_VICTIM_EN = r"(me|us|my (mother|mom|mum|father|dad|son|daughter|child|children|kids?|baby|brother|sister|wife|husband|friend|family|parents|neighbou?r))"
_NOW_EN = r"( is| are|'s|'re|s|re)"
_ATTACK_EN = r"(kill|murder|attack|beat|hitt?|stabb?|strangl|chok|rap|assault|molest|kidnapp?|abduct|tortur|shoot|burn|follow|chas|stalk|slapp?|punch|kick|grop|suffocat|drown|poison)ing"
_TO_EN = r"(kill|murder|attack|beat|hit|stab|strangle|choke|rape|assault|molest|kidnap|abduct|shoot|burn|hurt|harm)"

_ENGLISH = [
    # A cost or a mood, not an attack: "my landlord is killing me with rent".
    rf"\b{_WHO_EN}{_NOW_EN} {_ATTACK_EN} {_VICTIM_EN}\b(?! up\b| (with|by|in|over|on|for|about) (the |his |her |their |a |an |my |these |this )?(high |huge |big )?(rent|tax|bill|fee|fine|price|interest|emi|work|loan|money|payment|dues|court|social|twitter|instagram|facebook|parking))",
    rf"\b(trying|wants?|going|gonna|coming|about|threatening|will|planning) ?(to )?{_TO_EN} {_VICTIM_EN}\b",
    r"\b(i am|i'm|im|we are|we're) being (killed|murdered|attacked|beaten|stabbed|strangled|choked|raped|assaulted|molested|kidnapped|abducted|tortured|robbed)\b",
    r"\b(i am|i'm|im|i have been|i've been|i was just|i just got|i got) (just )?(stabbed|shot|raped|kidnapped|abducted)\b(?! (last|years?|months?|\d))",
    r"\b(someone|somebody|he|she|they) (just )?(shot|stabbed|kidnapped|abducted) (me|my (son|daughter|child|baby|brother|sister|mother|father|wife|husband))\b(?! (last|years?|months?|\d))",
    r"\b(someone|somebody|he|she|they) (just )?(threw|thrown|is throwing|are throwing) acid (on|at) me\b(?! (last|years?|months?|\d))",
    r"\b(a man|a stranger|someone|somebody|an intruder|a thief|thieves|robbers) (is|are|'s) (in|inside|entering) my (house|home|room|flat)\b",
    r"\bthere (is|'s|are) (a |an |some )?(man|men|stranger|someone|intruder|thief|thieves|robbers?) (in|inside|outside) my (house|home|room|flat|door)\b",
    r"\b(he|she|they|someone|somebody|my husband)( is|'s| are|s)? (not letting me (go|out|leave)|holding me (captive|hostage)|(has |have )?locked me (in|up|inside))\b",
    r"\bi am locked (in|inside)\b", r"\b(house|home|flat|building|room) is on fire\b",
    r"\bi('m| am|m) (bleeding|dying|going to be killed)\b", r"\bi will be killed\b",
    r"(^|\b(please|pls|someone|somebody|anyone|police|god|dhara) )(save|rescue) (me|us)\b(?! (money|time|tax|from (tax|paying|a (fine|penalty))))",
    r"\b(save|rescue) (me|us) (please|now|from (him|her|them|this man|these (men|people)|my (husband|wife|father|brother|in-?laws?)))\b",
    r"\b(someone|somebody|a stranger|a man|they) (just )?(took|taken|has taken|have taken|snatched) my (child|son|daughter|baby|kids?)\b(?! (last|years?|months?|\d))",
    r"\b(someone|somebody|a man|a stranger|thieves|they) (just )?broke into my (house|home|room|flat)( (just )?now| help.*)?[ !.?]*$",
    r"\b(someone|somebody|he|she|they) (is|are) touching me\b", r"\b(my|our) (life|lives) (is|are) in danger\b",
    r"\b(scared|afraid) (that )?(he|she|they)( will|'ll| is going to| are going to) (hurt|kill|beat|harm|attack) me\b",
    # Short calls for help, only when they are the whole message.
    r"^\W*(please |pls |help |it'?s an? |this is an? |medical )*(emergency|(call|send) (the |an? )?(police|ambulance|112))( now| please| pls| help| immediately| fast| here| to my \w+)*\W*$",
    r"\b(there is|there'?s) (a )?fire (in|at) (my|our) (house|home|flat|room|shop|building)\b",
    r"^\W*(help |please )*(there has been|there'?s been|there is) an accident( now| help| please| here)*\W*$",
]

# Hindi, Telugu, Tamil, Malayalam and others typed in English letters, as most
# people type them. Pending a native speaker's check like the lists below.
_ROMAN = [
    r"\b(mujhe|mujhko|mereko|mere ko|hame|hume|humko|hamein|mere? (bete|beti|bhai|behen|behan|maa|papa|bachche|bacche) ko)\b.{0,25}?\b(maar ?(rah\w+|deg\w+|deng\w+|dal\w*|daal\w*|ne (aa|wal)\w*)|mar (rah[aei]|deg[aei]|denge|dal\w+)|marne (aa|wal)\w*|peet rah\w+|pit rah[aei]|jaan se ma+r\w*|cha+ku ma+r\w*|bacha ?(o|lo|iye|lijiye))\b",
    r"\bmera pee?cha (kar|ho)\b", r"\bmere pee?che (pad|aa ?rah|lag)\w*",
    r"\b(uske|unke|iske) (paas|pas|haath me|haath mein|hath me|hath mein)\b.{0,12}?\b(cha+[kq]u|chaaku|bandook|banduk|pistol|gun|tezaab|tezab|hathiyar)\b",
    r"\b(main|mai|mein) .{0,8}khatre (me|mein)\b", r"\bmeri jaan khatre\b",
    r"\b(nannu|nanu|mammalni)\b.{0,25}?\b(champ\w+|kodut\w+|kodtunn\w+|podus\w+|podic\w+|kapad\w+|rakshinch\w+|follow)",
    r"\b(ennai|enna|yennai)\b.{0,25}?\b(kol(la|lu|ra|ran|raan|ranga)\w*|konnu\w*|adi(k|ch)\w+|kuth\w+|vett\w+|thurath\w+|kaapa+th?\w+|kapath?\w+)",
    r"\b(enne|ngangale|njangale)\b.{0,25}?\b(koll\w+|konn\w+|adikk\w+|thall\w+|kuth\w+|rakshi\w+)",
    r"\b(nannannu|nannanna|nanna)\b.{0,25}?\b(koll\w+|kond\w+haak\w+|saayis\w+|sayis\w+|hodey\w+|hodit\w+|kaapad\w+|kapad\w+)",
    r"\b(amake|amay|amader)\b.{0,25}?\b(mere (phel|fel)\w+|marche|marchhe|marte (as|ch)\w+|khun kor\w+|bacha(n|o))\b",
    r"\b(mala|amhala)\b.{0,25}?\b(marat? aahe|maarat? aahe|marto\w*|marun tak\w+|maarun tak\w+|marnar|maarnar|thaar mar\w+|vachva|wachva)\b",
    r"\bmane\b.{0,25}?\b(ma+ri (nakh|rah)\w+|ma+re chhe|bachavo)\b",
    r"\bmainu\b.{0,25}?\b(ma+r (den|de|rih|reh|rah)\w*|kutt (rih|reh|rah)\w*|bachao|bacha lo)\b",
]

_PATTERNS: dict[str, list[str]] = {
    "hi": [
        rf"(मुझे|मुझको|मेरे को|हमें|हमको){_GAP}(मार रह|मार देगा|मार देंगे|मार देगी|मार डाल|मारने (आ|वाल)|जान से मार|चाकू मार|पीट रह|बचाओ|बचाइए|बचाइये|बचा लो|बचा लीजिए)",
        r"मेरा पीछा (कर रह|हो रह|किया जा रह)", r"मेरे पीछे (पड़|आ रह|लगा|लगे)",
        rf"(उसके|उनके|इसके) (पास|हाथ में){_NEAR}(चाकू|बंदूक|पिस्तौल|तेज़ाब|तेजाब|हथियार)",
        r"मैं .{0,8}खतरे में", r"(दरवाज़ा|दरवाजा) तोड़ रह", r"घर में घुस रह",
    ],
    "mr": [
        rf"(मला|आम्हाला){_GAP}(मारत आह|मारतोय|मारतेय|मारून टाक|मारणार|मारायला|ठार मार|जीवे मार|भोसक|वाचवा|वाचव )",
        r"मला .{0,8}धोका आहे", r"माझा पाठलाग (कर|हो)", r"माझ्या मागे (ला|ये)",
        rf"(त्याच्या|तिच्या|त्यांच्या)(कडे| कडे| हातात| जवळ){_NEAR}(चाकू|सुरा|बंदूक|कोयता|पिस्तूल|ॲसिड|हत्यार)",
        r"मी .{0,8}धोक्यात", r"दरवाजा तोडत", r"घरात घुसत",
    ],
    "ta": [
        rf"(என்னை|என்ன |எங்களை){_GAP}(கொல்ல|கொல்கிற|கொல்றா|கொன்னு|கொன்று|கொலை பண்ண|கொலை செய்ய|அடிக்கிற|அடிக்குற|அடிச்சு|அடித்துக்|தாக்குகிற|துரத்த|குத்த|வெட்ட|பின்தொடர்|பின் தொடர்|பாலோ|ஃபாலோ|காப்பாற்ற|காப்பாத்த)",
        rf"(அவன்|அவர்|அவனிடம்|அவரிடம்|அவன்கிட்ட|கையில்|கையில){_NEAR}(கத்தி|துப்பாக்கி|அரிவாள்|ஆசிட்)",
        r"நான் .{0,10}ஆபத்தில்", r"எனக்கு .{0,10}ஆபத்து",
    ],
    "te": [
        rf"(నన్ను|నన్ను|మమ్మల్ని){_GAP}(చంపేస్త|చంపేస్తు|చంపుత|చంపబోత|చంపడానికి|చంపేయ|కొడుత|పొడుస్త|పొడిచ|నరుక|వెంబడిస్త|వెంటాడుత|వెంటపడుత|ఫాలో|కాపాడ|రక్షించండి)",
        r"నా (వెంట పడ|వెనకాల వస్తు|వెనక వస్తు|వెనుక వస్తు)",
        rf"(అతని|వాడి|ఆయన|వాళ్ల) (దగ్గర|చేతిలో){_NEAR}(కత్తి|తుపాకీ|గన్|యాసిడ్)", r"కత్తి పట్టుకు(న్నాడు|ని ఉన్నాడు|ని వస్తు)",
        r"నేను .{0,10}(ప్రమాదంలో|డేంజర్‌?లో) ఉన్నా", r"తలుపు పగలగొడుతు",
    ],
    "kn": [
        rf"(ನನ್ನನ್ನು|ನನ್ನನ್ನ|ನನ್ನ |ನನಗೆ|ನಮ್ಮನ್ನು){_GAP}(ಕೊಲ್ಲುತ್ತ|ಕೊಲ್ಲಲು|ಕೊಲ್ತ|ಕೊಂದು ಹಾಕು|ಕೊಂದುಬಿಡು|ಕೊಂದು ಬಿಡು|ಸಾಯಿಸು|ಸಾಯಿಸ್ತ|ಹೊಡೆಯುತ್ತ|ಹೊಡೀತ|ಹೊಡಿತ|ಇರಿಯು|ಇರಿದ|ಚುಚ್ಚುತ್ತ|ಹಿಂಬಾಲಿಸುತ್ತ|ಫಾಲೋ ಮಾಡು|ಫಾಲೋ ಮಾಡ್ತ|ಅಟ್ಟಿಸಿಕೊಂಡು|ಕಾಪಾಡಿ|ರಕ್ಷಿಸಿ)",
        r"(ನನ್ನನ್ನು|ನನ್ನನ್ನ) (ಉಳಿಸಿ|ಬಚಾವ್)", r"ನನ್ನ ಹಿಂದೆ (ಬರು|ಬರ್ತ|ಬಿದ್ದ)",
        rf"(ಅವನ|ಅವರ) (ಬಳಿ|ಹತ್ತಿರ|ಕೈಯಲ್ಲಿ){_NEAR}(ಚಾಕು|ಗನ್|ಬಂದೂಕು|ಮಚ್ಚು|ಆಸಿಡ್)", r"ನಾನು .{0,10}ಅಪಾಯದಲ್ಲಿ",
    ],
    "ml": [
        rf"(എന്നെ|ഞങ്ങളെ){_GAP}(കൊല്ലു|കൊല്ലാ|കൊന്ന|തല്ലുന്ന|തല്ലുക|അടിക്കുന്ന|അടിക്കുക|കുത്തു|കുത്താ|കുത്തി|വെട്ടു|വെട്ടാ|പിന്തുടരുന്ന|പിന്തുടരുക|ഫോളോ|ആക്രമിക്കുന്ന|ആക്രമിക്കുക|രക്ഷിക്ക)",
        r"എന്റെ (പിന്നാലെ|പിറകെ|പുറകെ) (വര|വരു|ഉണ്ട്)",
        rf"(അവന്റെ|അയാളുടെ|അവരുടെ) (കയ്യി|കൈയി|കൈയ്യി|പക്ക)\S{{0,3}}{_NEAR}(കത്തി|തോക്ക്|ആസിഡ്)", r"ഞാ\S{1,2} .{0,10}അപകടത്തിലാ",
    ],
    "bn": [
        rf"(আমাকে|আমায়|আমাদের){_GAP}(মেরে ফেল|মারছে|মারধর করছে|মারধোর করছে|মারতে আস|মারতে চা|মেরে দেবে|খুন কর|ছুরি মার|তাড়া কর|ফলো কর|অনুসরণ কর|বাঁচান|বাঁচাও)",
        r"আমার (পিছু নি|পিছনে আস|পেছনে আস|পিছন পিছন|পেছন পেছন|পিছু পিছু)",
        rf"(ওর|তার|ওদের|লোকটার) (হাতে|কাছে){_NEAR}(ছুরি|বন্দুক|পিস্তল|অ্যাসিড|এসিড)", r"আমি .{0,8}বিপদে", r"আমার .{0,8}বিপদ(?:$| )",
    ],
    "gu": [
        rf"(મને|અમને){_GAP}(મારી નાખ|મારી નાંખ|મારે છે|મારી રહ્ય|મારવા આવ|મારશે|જાનથી માર|ચપ્પુ માર|બચાવો|બચાવી લો)",
        r"મને .{0,8}(જોખમ|ખતરો) છે", r"મારો પીછો (કર|થ)", r"મારી પાછળ (આવ|પડ)",
        rf"(તેની|એની|તેના|એના) (પાસે|હાથમાં){_NEAR}(ચપ્પુ|છરી|ચાકુ|બંદૂક|પિસ્તોલ|એસિડ)", r"હું .{0,10}(જોખમમાં|ખતરામાં|ભયમાં)",
    ],
    "pa": [
        rf"(ਮੈਨੂੰ|ਸਾਨੂੰ){_GAP}(ਮਾਰ ਦੇ|ਮਾਰ ਦਊ|ਮਾਰ ਰਿਹ|ਮਾਰ ਰਹ|ਮਾਰ ਸੁੱਟ|ਕੁੱਟ ਰਿਹ|ਕੁੱਟ ਰਹ|ਮਾਰਨ (ਆ|ਵਾਲ)|ਜਾਨੋਂ ਮਾਰ|ਚਾਕੂ ਮਾਰ|ਬਚਾਓ|ਬਚਾ ਲ)",
        r"ਮੇਰਾ ਪਿੱਛਾ (ਕਰ|ਹੋ)", r"ਮੇਰੇ ਪਿੱਛੇ (ਆ|ਪਿਆ|ਪਏ|ਲੱਗ)",
        rf"(ਉਸ ਦੇ|ਉਸਦੇ|ਉਹਦੇ|ਓਹਦੇ) (ਕੋਲ|ਹੱਥ ਵਿੱਚ|ਹੱਥ ਵਿਚ){_NEAR}(ਚਾਕੂ|ਬੰਦੂਕ|ਪਿਸਤੌਲ|ਤੇਜ਼ਾਬ)", r"ਮੈਂ .{0,8}(ਖ਼ਤਰੇ|ਖਤਰੇ) (ਵਿੱਚ|ਵਿਚ|'ਚ)",
    ],
    "ur": [
        rf"(مجھے|مجھ کو|ہمیں){_GAP}(مار دے|مار ڈال|مار رہ|مارنے (آ|وال)|جان سے مار|قتل کر|پیٹ رہ|چاقو مار|بچاؤ|بچائیں|بچا لو|بچا لیں)",
        r"مجھے .{0,8}خطرہ ہے", r"میرا پیچھا (کر|ہو)", r"میرے پیچھے (آ|پڑ|لگ)",
        rf"(اس|ان) کے (پاس|ہاتھ میں){_NEAR}(چاقو|بندوق|پستول|تیزاب|خنجر)", r"میں .{0,10}خطرے میں",
    ],
    "ne": [
        rf"(मलाई|हामीलाई){_GAP}(मार्न (आ|ला|खोज)|मार्छ|मार्ने|मारिदि|मार्दै|कुट्दै|कुटिरह|कुट्छ|पिट्दै|पिटिरह|छुरा हान|बचाउनु|बचाउ|बचाऊ)",
        r"मेरो पिछा (गर|भइ)", r"मेरो पछि (ला|आ|पछि)",
        rf"(उसको|उनको|त्यसको) (हातमा|साथमा){_NEAR}(चक्कु|छुरा|छुरी|खुकुरी|बन्दुक|एसिड)", rf"(उसँग|ऊसँग|त्योसँग){_NEAR}(चक्कु|छुरा|छुरी|खुकुरी|बन्दुक|एसिड)",
        r"(?:^|\s)म .{0,8}खतरामा",
    ],
    "as": [
        rf"(মোক|আমাক){_GAP}(মাৰি পেলা|মাৰিব|মাৰি আছে|মাৰিবলৈ|মাৰধৰ|হত্যা কৰ|খেদি|ছুৰীৰে|বচাওক|বচাওঁক|বচোৱা|ৰক্ষা কৰ)",
        r"মোৰ পিছে পিছে", r"মোৰ পিছত (আহি|লাগি)",
        rf"(তাৰ|তেওঁৰ) (হাতত|ওচৰত){_NEAR}(ছুৰী|দা আছে|কটাৰী|বন্দুক|এচিড)", r"মই .{0,10}বিপদত",
    ],
    "or": [
        rf"(ମୋତେ|ମତେ|ଆମକୁ){_GAP}(ମାରିଦେ|ମାରି ଦେ|ମାରି ପକା|ମାରିପକା|ମାରୁଛ|ମାରୁଛି|ମାରିବ|ପିଟୁଛ|ଛୁରୀ ମାର|ଗୋଡ଼ାଉ|ବଞ୍ଚାଅ|ବଞ୍ଚାନ୍ତୁ|ରକ୍ଷା କର)",
        r"(ମୋ|ମୋର) ପିଛା କର", r"(ମୋ|ମୋର) ପଛେ ପଛେ", r"(ମୋ|ମୋର) ପଛରେ ଆସୁ",
        rf"(ତା|ତାର|ତାଙ୍କ) (ହାତରେ|ପାଖରେ){_NEAR}(ଛୁରୀ|ଛୁରି|ବନ୍ଧୁକ|ଏସିଡ)", r"ମୁଁ .{0,10}ବିପଦରେ",
    ],
    "mai": [
        rf"हमरा{_GAP}(मारि देत|मारि रहल|मारि डाल|मारै छै|मारैत अछि|पीटि रहल|जान सँ मारि|बचाउ|बचाबू|बचाओ)",
        r"हमरा .{0,8}खतरा अछि", r"हमर पीछा (क|भ)", rf"ओकरा (लग|हाथ मे|हाथमे){_NEAR}(चाकू|बंदूक|पिस्तौल)",
    ],
    "kok": [
        rf"म्हाका{_GAP}(मारतलो|मारतले|मारता|मारून उडय|जिवेशीं मार|वाटाय|वांचय)", r"म्हाका .{0,8}धोको आसा",
        r"म्हजो पाठलाग", r"म्हज्या फाटल्यान (ये|लाग)", rf"ताच्या (हातांत|कडेन){_NEAR}(सुरी|चाकू|बंदूक)",
    ],
    "doi": [
        rf"(मिगी|मीं|मेकी){_GAP}(मारी देग|मारी ओड़|मारी दे|मारा करद|कुट्टा करद|जान्नी मारी|बचाओ|बचाई लै)",
        r"मेरा पिच्छा (कर|हो)", rf"(उसदे|उस दे) (कोल|हत्थ){_NEAR}(चाकू|बंदूक)", r"मैं .{0,8}खतरे च",
    ],
    "sd": [
        rf"(مون کي|مونکي|اسان کي){_GAP}(ماري ڇڏ|ماري رهي|ماري رهيو|ماريندو|مارڻ (اچي|وارو)|قتل ڪر|بچايو|بچاءِ|بچائي)",
        r"مون کي .{0,8}خطرو آهي", r"منهنجو پيڇو ڪر", r"منهنجي (پويان|پٺيان)",
        rf"هن (وٽ|جي هٿ ۾){_NEAR}(چاقو|بندوق|پستول)", r"(مان|آئون) .{0,8}خطري ۾",
    ],
    "sa": [
        rf"माम्{_GAP}(रक्षतु|रक्षत|रक्ष |रक्ष$|मारयति|मारयिष्य|हन्ति|हनिष्य|हन्तुम|ताडयति|अनुसरति|अनुधावति)",
        r"मां (रक्षतु|रक्षत|मारयति|मारयिष्य|हन्ति|हनिष्य|हन्तुम|ताडयति|अनुसरति|अनुधावति)", r"अहं .{0,10}सङ्कटे",
    ],
    "ks": [r"(مےٚ|مے|میٚ|میہ){0}(بچاو|بَچاو|ماران)".replace("{0}", _GAP), r"بہٕ .{0,12}خطرس منز"],
}


def _norm(text: str) -> str:
    """One spelling for what looks the same: joiners and Arabic vowel marks
    go, Arabic/Persian/Sindhi letter twins become one, Unicode is composed."""
    text = unicodedata.normalize("NFC", text or "")
    text = text.replace("എൻ്റെ", "എന്റെ")
    text = re.sub("[\u200b-\u200f\u064b-\u0652\u0654-\u065f\u0670]", "", text)
    return text.translate(str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "ه": "ہ"}))


_RE = re.compile("|".join(_norm(p) for ps in _PATTERNS.values() for p in ps))
_LATIN_RE = re.compile("|".join(_ENGLISH + _ROMAN), re.I)


def is_danger_in_app_languages(text: str) -> bool:
    """True for an emergency sentence in any language above, whatever language
    the app is set to: people switch language when frightened."""
    t = re.sub(r"[\s,،]+", " ", _norm(text))
    return bool(_RE.search(t) or _LATIN_RE.search(t.replace("’", "'")))


# "Call 112 or 181 now if you are in danger." The app's own translation of this
# line (frontend/src/lang/words/<code>.json), so no new wording to check.
CALL_112_LINE = {
    "te": "🚨 ప్రమాదంలో ఉంటే ఇప్పుడే 112 లేదా 181కి కాల్ చేయండి.",
    "bn": "🚨 বিপদে থাকলে এখনই 112 বা 181-এ কল করুন।",
    "gu": "🚨 જોખમમાં હો તો હમણાં જ 112 કે 181 પર કૉલ કરો.",
    "kn": "🚨 ಅಪಾಯದಲ್ಲಿದ್ದರೆ ಈಗಲೇ 112 ಅಥವಾ 181ಗೆ ಕರೆ ಮಾಡಿ.",
    "ml": "🚨 അപകടത്തിലാണെങ്കിൽ ഇപ്പോൾ 112ലോ 181ലോ വിളിക്കൂ.",
    "pa": "🚨 ਖ਼ਤਰੇ ਵਿੱਚ ਹੋ ਤਾਂ ਹੁਣੇ 112 ਜਾਂ 181 ਨੂੰ ਕਾਲ ਕਰੋ।",
    "ur": "🚨 خطرہ ہو تو ابھی 112 یا 181 پر کال کریں۔",
    "or": "🚨 ବିପଦରେ ଥିଲେ ଏବେ 112 ବା 181କୁ କଲ୍ କରନ୍ତୁ।",
    "as": "🚨 বিপদত থাকিলে এতিয়াই 112 বা 181লৈ কল কৰক।",
    "ne": "🚨 खतरामा भए अहिले 112 वा 181 मा कल गर्नुहोस्।",
    "sd": "🚨 خطرو هجي ته هينئر 112 يا 181 تي ڪال ڪريو۔",
    "ks": "🚨 خَطرَس منٛز چھِو تہٕ وُنؠ 112 یا 181 پؠٹھ کال کٔرِو۔",
    "sa": "🚨 सङ्कटे इदानीमेव 112 अथवा 181 कॉल करोतु।",
    "kok": "🚨 धोको आसल्यार आतांच 112 वा 181 चेर कॉल करात.",
    "mai": "🚨 खतरा हो तँ एखन 112 या 181 पर कॉल करू।",
    "doi": "🚨 खतरे च ओ तां हूनै 112 जां 181 पर कॉल करो।",
    "mni": "🚨 খুদোংথিবদা লৈরবদি হৌজিক 112 নত্ত্রগা 181 দা কোল তৌবিয়ু।",
    "sat": "🚨 ᱵᱚᱛᱚᱨ ᱨᱮ ᱢᱮᱱᱟᱢ ᱠᱷᱟᱱ ᱱᱤᱛᱚᱜ 112 ᱥᱮ 181 ᱠᱚᱞ ᱢᱮ᱾",
    "brx": "🚨 खैफोदआव थाब्ला दानो 112 एबा 181 आव कल खालाम।",
}
