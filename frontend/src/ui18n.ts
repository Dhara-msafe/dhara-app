/**
 * UI strings for the redesigned DHARA shell + Women's Shield.
 *
 * Every visible label routes through tr(key, lang) so the WHOLE app switches
 * language when the user changes it. English is the default and the fallback;
 * Hindi is complete (matches the design). Other languages fall back to English
 * until their tables are filled in (tr() handles this gracefully).
 *
 * NOTE: all legal substance (section numbers, rights text, helpline numbers)
 * comes from the backend corpus / service directory — never authored here.
 */
import { translate } from './lang/translate';

type L = { en: string; hi?: string; mr?: string; ta?: string; [k: string]: string | undefined };

export const UI: Record<string, L> = {
  // ── Bottom navigation ────────────────────────────────────────────
  'nav.home':    { en: 'Home',     hi: 'होम',       mr: 'होम',      ta: 'முகப்பு' },
  'nav.rights':  { en: 'Rights',   hi: 'अधिकार',    mr: 'हक्क',     ta: 'உரிமைகள்' },
  'nav.ask':     { en: 'Ask · पूछें', hi: 'पूछें',  mr: 'विचारा',   ta: 'கேள்' },
  'nav.myfiles': { en: 'My files', hi: 'मेरी फ़ाइलें', mr: 'माझ्या फायली', ta: 'என் ஃபைல்கள்' },
  'nav.me':      { en: 'Me',       hi: 'मैं',       mr: 'मी',       ta: 'நான்' },

  // ── Global shell ─────────────────────────────────────────────────
  'shell.help':  { en: 'Help / मदद', hi: 'मदद' },
  'shell.sos':   { en: 'SOS', hi: 'SOS' },
  'shell.tagline': { en: 'Your legal rights', hi: 'आपके कानूनी अधिकार', mr: 'तुमचे कायदेशीर हक्क', ta: 'உங்கள் சட்ட உரிமைகள்' },

  // ── Home ─────────────────────────────────────────────────────────
  'home.greeting':   { en: 'Namaste', hi: 'नमस्ते', mr: 'नमस्कार', ta: 'வணக்கம்' },
  // 21 Dec 2026 (owner): greeting for the time of day, in the Home profile card.
  'home.goodMorning':   { en: 'Good morning', hi: 'सुप्रभात', mr: 'शुभ सकाळ', ta: 'காலை வணக்கம்' },
  'home.goodAfternoon': { en: 'Good afternoon', hi: 'शुभ दोपहर', mr: 'शुभ दुपार', ta: 'மதிய வணக்கம்' },
  'home.goodEvening':   { en: 'Good evening', hi: 'शुभ संध्या', mr: 'शुभ संध्याकाळ', ta: 'மாலை வணக்கம்' },
  'home.offline':    { en: 'Offline pack ready', hi: 'ऑफ़लाइन पैक तैयार', mr: 'ऑफलाइन पॅक तयार', ta: 'ஆஃப்லைன் தகவல் தயார்' },
  'home.askTitle':   { en: 'Tell DHARA what happened', hi: 'DHARA को बताएँ क्या हुआ', mr: 'DHARA ला सांगा काय झाले', ta: 'நடந்ததை DHARA-விடம் சொல்லுங்கள்' },
  'home.askSub':     { en: 'Speak — DHARA understands your language', hi: 'बोलिए, DHARA आपकी भाषा समझता है', mr: 'बोला — DHARA तुमची भाषा समजते', ta: 'பேசுங்கள், DHARA-வுக்கு உங்கள் மொழி புரியும்' },
  'home.holdToSpeak':{ en: 'Tap to speak · any Indian language', hi: 'बोलने के लिए दबाएँ · कोई भी भारतीय भाषा', mr: 'बोलण्यासाठी टॅप करा', ta: 'பேச தட்டவும் · எந்த இந்திய மொழியிலும்' },
  'home.type':       { en: 'Type', hi: 'लिखें', mr: 'टाइप करा', ta: 'டைப் செய்ய' },
  'home.scan':       { en: 'Scan a notice', hi: 'नोटिस स्कैन करें', mr: 'नोटीस स्कॅन करा', ta: 'நோட்டீஸை ஸ்கேன் செய்ய' },
  'home.trySaying':  { en: 'Try saying', hi: 'ऐसे कहें', mr: 'असे म्हणा', ta: 'இப்படிக் கேளுங்கள்' },
  'home.try1':       { en: '“Police won\u2019t write my FIR”', hi: '“पुलिस FIR नहीं लिख रही”' },
  'home.try2':       { en: '“Landlord won\u2019t return deposit”', hi: '“मकान मालिक जमा रकम नहीं लौटा रहा”' },
  'home.try3':       { en: '“I lost my passport”', hi: '“मेरा पासपोर्ट खो गया”' },
  'home.forYou':     { en: 'For you right now', hi: 'आपके लिए', mr: 'आत्ता तुमच्यासाठी', ta: 'இப்போது உங்களுக்காக' },
  'home.journeys':   { en: 'Help journeys', hi: 'मदद के रास्ते', mr: 'मदतीचे मार्ग', ta: 'உதவி வழிகள்' },
  'home.journeysSub':{ en: 'Pick one, or just speak', hi: 'एक चुनें, या बस बोलें', mr: 'एक निवडा, किंवा बोला', ta: 'ஒன்றைத் தேர்வு செய்யுங்கள், அல்லது பேசுங்கள்' },
  'home.allHelp':    { en: 'All help', hi: 'सारी मदद', mr: 'सर्व मदत', ta: 'எல்லா உதவிகளும்' },
  'home.verified':   { en: 'Answers draw on', hi: 'जवाब खोजे जाते हैं', mr: 'उत्तरे आधारित आहेत', ta: 'பதில்களுக்கான ஆதாரம்' },
  'home.verifiedSub':{ en: 'current Indian law (BNS 2023, BNSS, Constitution).', hi: 'मौजूदा भारतीय कानून में।', mr: 'सध्याच्या भारतीय कायद्यावर.', ta: 'தற்போதைய இந்திய சட்டம் (BNS 2023, BNSS, அரசியலமைப்பு).' },
  'home.why':        { en: 'Why?', hi: 'क्यों?', mr: 'का?', ta: 'ஏன்?' },
  'home.myFiles':    { en: 'My files', hi: 'मेरी फ़ाइलें', mr: 'माझ्या फायली', ta: 'என் ஃபைல்கள்' },
  'home.seeAll':     { en: 'See all', hi: 'सभी देखें', mr: 'सर्व पहा', ta: 'எல்லாம் பார்க்க' },
  'common.new':      { en: 'NEW', hi: 'नया', mr: 'नवीन', ta: 'புதியது' },
  'common.preview':  { en: 'Preview', hi: 'प्रीव्यू', mr: 'प्रिव्ह्यू', ta: 'முன்னோட்டம்' },

  // ── Journey tiles ────────────────────────────────────────────────
  'j.shield':        { en: 'Women\u2019s Shield', hi: 'महिला सुरक्षा', mr: 'महिला सुरक्षा', ta: 'பெண்கள் கவசம்' },
  'j.shield.sub':    { en: 'महिला सुरक्षा', hi: 'महिला सुरक्षा' },
  // UI_V22_HOME_SIMPLE: Head out and Family Journey become tiles in the Help
  // journeys grid. English only on purpose — tr() falls back to en, and an
  // invented Hindi/Marathi/Tamil string is worse than an English one. Both
  // need a native check before the grid ships in those languages.
  'j.headout':       { en: 'Head out safely' },
  'j.family':        { en: 'Family Journey' },
  'j.missing':       { en: 'Missing person', hi: 'गुमशुदा व्यक्ति', mr: 'हरवलेली व्यक्ती', ta: 'காணாமல் போனவர்' },
  'j.missing.sub':   { en: 'गुमशुदा', hi: 'गुमशुदा' },
  'j.police':        { en: 'Police & FIR', hi: 'पुलिस और FIR', mr: 'पोलिस आणि FIR', ta: 'போலீஸ் & FIR' },
  'j.police.sub':    { en: 'पुलिस', hi: 'पुलिस' },
  'j.visitor':       { en: 'Visitor help', hi: 'पर्यटक सहायता', mr: 'पर्यटक मदत', ta: 'வெளிநாட்டவர் உதவி' },
  'j.visitor.sub':   { en: 'पर्यटक', hi: 'पर्यटक' },
  'j.cyber':         { en: 'Cyber fraud', hi: 'साइबर धोखा', mr: 'सायबर फसवणूक', ta: 'சைபர் மோசடி' },
  'j.cyber.sub':     { en: 'साइबर', hi: 'साइबर' },
  'j.consumer':      { en: 'Consumer', hi: 'उपभोक्ता', mr: 'ग्राहक', ta: 'நுகர்வோர்' },
  'j.consumer.sub':  { en: 'उपभोक्ता', hi: 'उपभोक्ता' },
  'j.voter':         { en: 'Voter help', hi: 'मतदाता सहायता', mr: 'मतदार मदत', ta: 'வாக்காளர் உதவி' },
  'j.voter.sub':     { en: 'मतदाता', hi: 'मतदाता' },

  // ── All help ─────────────────────────────────────────────────────
  'all.title':       { en: 'All help', hi: 'सारी मदद', mr: 'सर्व मदत', ta: 'எல்லா உதவிகளும்' },
  'all.search':      { en: 'Say or type your problem…', hi: 'अपनी समस्या बोलें या लिखें…', mr: 'तुमची समस्या सांगा किंवा लिहा…', ta: 'உங்கள் பிரச்சினையைச் சொல்லுங்கள் அல்லது டைப் செய்யுங்கள்…' },
  'all.f.all':       { en: 'All', hi: 'सभी', mr: 'सर्व', ta: 'எல்லாம்' },
  'all.f.safety':    { en: 'Safety', hi: 'सुरक्षा', mr: 'सुरक्षा', ta: 'பாதுகாப்பு' },
  'all.f.police':    { en: 'Police & court', hi: 'पुलिस और अदालत', mr: 'पोलिस व न्यायालय', ta: 'போலீஸ் & கோர்ட்' },
  'all.f.everyday':  { en: 'Everyday', hi: 'रोज़मर्रा', mr: 'रोजचे', ta: 'அன்றாடம்' },
  'all.sec.safety':  { en: 'SAFETY', hi: 'सुरक्षा', mr: 'सुरक्षा', ta: 'பாதுகாப்பு' },
  'all.sec.police':  { en: 'POLICE & COURT', hi: 'पुलिस और अदालत', mr: 'पोलिस व न्यायालय', ta: 'போலீஸ் & கோர்ட்' },
  'all.sec.everyday':{ en: 'EVERYDAY RIGHTS', hi: 'रोज़मर्रा के अधिकार', mr: 'रोजचे हक्क', ta: 'அன்றாட உரிமைகள்' },
  'all.sec.visitor': { en: 'FOR VISITORS', hi: 'पर्यटकों के लिए', mr: 'पर्यटकांसाठी', ta: 'வெளிநாட்டவருக்கு' },
  'all.sec.soon':    { en: 'COMING SOON', hi: 'जल्द आ रहा है', mr: 'लवकरच', ta: 'விரைவில் வருகிறது' },
  'all.soon':        { en: 'Tell me when it\u2019s ready', hi: 'तैयार होने पर बताएँ', mr: 'तयार झाल्यावर सांगा', ta: 'தயாரானதும் எனக்குச் சொல்லுங்கள்' },
  'all.shield.sub':  { en: 'Rights, safe journeys, private evidence', hi: 'अधिकार, सुरक्षित सफ़र, निजी सबूत' },
  // v2.2 phase 8 (UI_V22_P8): Police & FIR had the Women's Shield line. hi needs native review.
  'all.police.sub':  { en: 'File an FIR, your rights at the police station', hi: 'FIR लिखवाना, थाने में आपके अधिकार' },
  'all.missing.sub': { en: 'Report, share poster, next steps', hi: 'रिपोर्ट, पोस्टर, अगले कदम' },
  'all.emergency':   { en: 'Emergency', hi: 'इमरजेंसी', mr: 'आणीबाणी', ta: 'அவசரம்' },
  'all.emergency.sub':{ en: '112 and nearest help', hi: '112 और नज़दीकी मदद' },
  'all.children':    { en: 'Children', hi: 'बच्चे', mr: 'मुले', ta: 'குழந்தைகள்' },
  'all.children.sub':{ en: 'Childline 1098, POCSO help', hi: 'चाइल्डलाइन 1098, POCSO मदद' },
  'all.checkcase':   { en: 'Check my case', hi: 'मेरा केस देखें', mr: 'माझे प्रकरण पहा', ta: 'என் வழக்கைப் பார்க்க' },
  'all.checkcase.sub':{ en: 'eCourts status, next date', hi: 'eCourts पर केस, अगली तारीख' },
  'all.bail':        { en: 'Bail & hearing', hi: 'ज़मानत और सुनवाई', mr: 'जामीन व सुनावणी', ta: 'ஜாமீன் & விசாரணை' },
  'all.bail.sub':    { en: 'What happens next', hi: 'आगे क्या होगा' },
  'all.consumer.sub':{ en: 'Refunds, faulty goods', hi: 'रिफंड, खराब सामान' },
  'all.rent':        { en: 'Rent & home', hi: 'किराया और घर', mr: 'भाडे व घर', ta: 'வாடகை & வீடு' },
  'all.rent.sub':    { en: 'Deposit, eviction', hi: 'जमा रकम, घर से निकालना' },
  'all.work':        { en: 'Work & wages', hi: 'काम और वेतन', mr: 'काम व वेतन', ta: 'வேலை & சம்பளம்' },
  'all.work.sub':    { en: 'Unpaid salary, harassment', hi: 'बकाया वेतन, उत्पीड़न' },
  'all.voter.sub':   { en: 'Name missing, Form 6/8', hi: 'नाम गायब, फॉर्म 6/8' },
  'all.cyber.sub':   { en: '1930, freeze, report', hi: '1930, फ्रीज़, रिपोर्ट' },
  'all.intlvisitor': { en: 'International visitor', hi: 'अंतरराष्ट्रीय पर्यटक', mr: 'आंतरराष्ट्रीय पर्यटक', ta: 'வெளிநாட்டுப் பயணி' },
  'all.intlvisitor.sub': { en: 'Lost passport, FRRO, interpreter', hi: 'खोया पासपोर्ट, FRRO, दुभाषिया' },
  'all.land':        { en: 'Land records', hi: 'भूमि रिकॉर्ड', mr: 'जमीन नोंदी', ta: 'நில ஆவணங்கள்' },
  'all.rti':         { en: 'RTI request', hi: 'RTI आवेदन', mr: 'RTI विनंती', ta: 'RTI மனு' },

  // ── Women's Shield ───────────────────────────────────────────────
  'ws.title':        { en: 'Women\u2019s Shield', hi: 'महिला सुरक्षा', mr: 'महिला सुरक्षा', ta: 'பெண்கள் கவசம்' },
  'ws.subtitle':     { en: 'महिला सुरक्षा · मेरे अधिकार', hi: 'महिला सुरक्षा · मेरे अधिकार' },
  'ws.discreet':     { en: 'Discreet mode is on', hi: 'गुप्त मोड चालू है', mr: 'गुप्त मोड सुरू आहे', ta: 'மறைவு முறை ஆனில் உள்ளது' },
  'ws.discreet.off': { en: 'Discreet mode', hi: 'गुप्त मोड', mr: 'गुप्त मोड', ta: 'மறைவு முறை' },
  'ws.discreet.sub': { en: 'Someone watching? Tap Hide. This page closes and Home opens. Your PIN brings it back.', hi: 'कोई देख रहा है? छिपाएँ दबाएँ। यह पेज बंद होगा और होम खुलेगा।', mr: 'कोणी पाहत आहे? लपवा दाबा. हे पान बंद होईल आणि होम उघडेल.', ta: 'யாராவது பார்க்கிறார்களா? ‘மறை’ தட்டுங்கள். இந்தப் பக்கம் மூடி முகப்பு திறக்கும். உங்கள் PIN போட்டால் மீண்டும் வரும்.' },
  'ws.discreet.hide': { en: 'Hide', hi: 'छिपाएँ', mr: 'लपवा', ta: 'மறை' },
  'ws.discreet.hideA11y': { en: 'Hide this page and go to Home', hi: 'यह पेज छिपाएँ और होम पर जाएँ', mr: 'हे पान लपवा आणि होमवर जा', ta: 'இந்தப் பக்கத்தை மறைத்து முகப்புக்குச் செல்ல' },
  'ws.quickexit':    { en: 'Quick exit', hi: 'तुरंत बाहर', mr: 'क्विक एक्झिट', ta: 'உடனே வெளியேற' },
  'ws.rights':       { en: 'Know your rights', hi: 'अपने अधिकार जानें', mr: 'तुमचे हक्क जाणा', ta: 'உங்கள் உரிமைகளைத் தெரிந்துகொள்ளுங்கள்' },
  'ws.rights.sub':   { en: 'Two-sentence answers, read aloud', hi: 'दो लाइन में जवाब, बोलकर', mr: 'दोन ओळींची उत्तरे', ta: 'இரண்டு வரியில் பதில், சத்தமாகப் படித்துக் காட்டும்' },
  'ws.r.police':     { en: 'Police won\u2019t file', hi: 'पुलिस शिकायत नहीं लिख रही', mr: 'पोलिस नोंद करत नाहीत', ta: 'போலீஸ் புகாரை எடுக்கவில்லை' },
  'ws.r.violence':   { en: 'Violence at home', hi: 'घर में हिंसा', mr: 'घरात हिंसा', ta: 'வீட்டில் வன்முறை' },
  'ws.r.thrown':     { en: 'Thrown out of home', hi: 'घर से निकाल दिया', mr: 'घराबाहेर काढले', ta: 'வீட்டை விட்டு வெளியேற்றினார்கள்' },
  'ws.r.dowry':      { en: 'Dowry demands', hi: 'दहेज की माँग', mr: 'हुंड्याची मागणी', ta: 'வரதட்சணை கேட்கிறார்கள்' },
  'ws.r.work':       { en: 'Harassment at work', hi: 'काम की जगह पर उत्पीड़न', mr: 'कामावर छळ', ta: 'வேலை இடத்தில் தொல்லை' },
  'ws.r.stalking':   { en: 'Stalking & online abuse', hi: 'पीछा करना, ऑनलाइन परेशान करना', mr: 'पाठलाग व ऑनलाइन छळ', ta: 'பின்தொடர்தல் & ஆன்லைன் தொல்லை' },
  'ws.r.photos':     { en: 'Private photos leaked', hi: 'निजी फ़ोटो लीक', mr: 'खाजगी फोटो लीक', ta: 'தனிப்பட்ட ஃபோட்டோக்கள் லீக் ஆனது' },
  'ws.r.assault':    { en: 'After an assault', hi: 'हमले के बाद', mr: 'हल्ल्यानंतर', ta: 'தாக்குதலுக்குப் பிறகு' },
  'ws.r.arrested':   { en: 'If a woman is arrested', hi: 'महिला की गिरफ़्तारी पर', mr: 'महिलेला अटक झाल्यास', ta: 'ஒரு பெண் கைது செய்யப்பட்டால்' },
  'ws.r.children':   { en: 'Children\u2019s safety', hi: 'बच्चों की सुरक्षा', mr: 'मुलांची सुरक्षा', ta: 'குழந்தைகளின் பாதுகாப்பு' },
  'ws.tools':        { en: 'Safety tools', hi: 'सेफ़्टी टूल्स', mr: 'सुरक्षा साधने', ta: 'பாதுகாப்பு டூல்ஸ்' },
  'ws.circle':       { en: 'Trusted circle', hi: 'भरोसेमंद लोग', mr: 'विश्वासू मंडळ', ta: 'நம்பிக்கையானவர்கள்' },
  'ws.circle.sub':   { en: 'No one added yet', hi: 'अभी तक कोई नहीं जोड़ा गया', mr: 'अजून कोणीही जोडलेले नाही', ta: 'இன்னும் யாரையும் சேர்க்கவில்லை' },
  'ws.circle.sub.empty': { en: 'No one added yet', hi: 'अभी तक कोई नहीं जोड़ा गया', mr: 'अजून कोणीही जोडलेले नाही', ta: 'இன்னும் யாரையும் சேர்க்கவில்லை' },
  'ws.circle.sub.count': { en: '{n} of 3 people added', hi: '3 में से {n} जोड़े गए', mr: '3 पैकी {n} जोडले', ta: '3 பேரில் {n} பேரைச் சேர்த்தீர்கள்' },
  'ws.manage':       { en: 'Manage', hi: 'बदलें', mr: 'व्यवस्थापन', ta: 'மாற்ற' },
  'ws.checkin':      { en: 'Safe-journey check-in', hi: 'सुरक्षित सफ़र चेक-इन', mr: 'सुरक्षित-प्रवास चेक-इन', ta: 'பாதுகாப்பான பயண செக்-இன்' },
  'ws.checkin.sub':  { en: 'Private reminder on your phone only', hi: 'सिर्फ़ आपके फ़ोन पर रिमाइंडर', mr: 'फक्त तुमच्या फोनवर खाजगी रिमाइंडर', ta: 'உங்கள் ஃபோனில் மட்டும் வரும் தனிப்பட்ட நினைவூட்டல்' },
  'ws.locker':       { en: 'Evidence locker', hi: 'सबूत लॉकर', mr: 'पुरावा लॉकर', ta: 'ஆதார லாக்கர்' },
  'ws.locker.sub':   { en: 'Works offline', hi: 'बिना इंटरनेट भी चलता है', mr: 'ऑफलाइन काम करते', ta: 'இன்டர்நெட் இல்லாமலும் இயங்கும்' },
  'ws.locker.sub.count': { en: '{n} item(s) · works offline', hi: '{n} फ़ाइलें · बिना इंटरनेट भी चलता है', mr: '{n} वस्तू · ऑफलाइन काम करते', ta: '{n} ஃபைல்கள் · இன்டர்நெட் இல்லாமலும் இயங்கும்' },
  'ws.open':         { en: 'Open', hi: 'खोलें', mr: 'उघडा', ta: 'திற' },
  'ws.code':         { en: 'Code phrase', hi: 'गुप्त वाक्य', mr: 'गुप्त वाक्य', ta: 'ரகசிய வாக்கியம்' },
  'ws.code.sub':     { en: 'An ordinary sentence that opens help', hi: 'सुनने में आम बात, पर मदद बुलाती है', mr: 'मदत उघडणारे सामान्य वाक्य', ta: 'உதவியைத் திறக்கும் ஒரு சாதாரண வாக்கியம்' },
  'ws.setup':        { en: 'Set up', hi: 'सेट करें', mr: 'सेट करा', ta: 'அமைக்க' },
  'ws.talk':         { en: 'Talk to someone', hi: 'किसी से बात करें', mr: 'कोणाशी बोला', ta: 'யாரிடமாவது பேச' },
  'ws.talk.sub':     { en: 'Emergency numbers (calling will be enabled in a future update)', hi: 'आपातकालीन नंबर (कॉलिंग भविष्य के अपडेट में सक्षम होगी)', mr: 'आपत्कालीन क्रमांक (कॉलिंग भविष्यातील अपडेटमध्ये सक्षम होईल)', ta: 'அவசர எண்கள் (அழைப்பு வசதி அடுத்த அப்டேட்டில் வரும்)' },
  // v2.2 phase 6 (UI_V22_P6): built only from already-approved strings —
  // the 'ws.talk.sub' prefix + the 'em.tapcall' text used on Emergency.
  'ws.talk.sub.v22': { en: 'Emergency numbers — Tap to open dialler', hi: 'इमरजेंसी नंबर, डायलर खोलने के लिए टैप करें', mr: 'आपत्कालीन क्रमांक — डायलर उघडण्यासाठी टॅप करा', ta: 'அவசர எண்கள் — டயலரைத் திறக்க தட்டவும்' },
  'ws.plan':         { en: 'My safety plan', hi: 'मेरा सेफ़्टी प्लान', mr: 'माझी सुरक्षा योजना', ta: 'என் பாதுகாப்புத் திட்டம்' },
  'ws.plan.sub':     { en: 'Answer 8 questions at your own pace. Nothing is shared unless you choose.', hi: '8 सवालों के जवाब आराम से दें। आपके चाहे बिना कुछ शेयर नहीं होता।', mr: '8 प्रश्नांची उत्तरे तुमच्या गतीने द्या. तुम्ही निवडल्याशिवाय काहीही शेअर होत नाही.', ta: '8 கேள்விகளுக்கு நிதானமாகப் பதில் சொல்லுங்கள். நீங்கள் விரும்பாமல் எதுவும் பகிரப்படாது.' },
  'ws.start':        { en: 'Start', hi: 'शुरू करें', mr: 'सुरू करा', ta: 'தொடங்கு' },
  'hl.emergency':    { en: 'Emergency', hi: 'इमरजेंसी', mr: 'आणीबाणी', ta: 'அவசரம்' },
  'hl.women':        { en: 'Women', hi: 'महिला', mr: 'महिला', ta: 'பெண்கள்' },
  'hl.ncw':          { en: 'NCW', hi: 'NCW', mr: 'NCW', ta: 'NCW' },
  'hl.cyber':        { en: 'Cyber', hi: 'साइबर', mr: 'सायबर', ta: 'சைபர்' },
  'hl.legalaid':     { en: 'Legal aid', hi: 'कानूनी मदद', mr: 'कायदेशीर मदत', ta: 'சட்ட உதவி' },
  'hl.talk':         { en: 'Talk', hi: 'बातचीत', mr: 'बोला', ta: 'பேச' },

  // ── Emergency ────────────────────────────────────────────────────
  'em.danger':       { en: 'YOU MAY BE IN DANGER', hi: 'आप खतरे में हो सकते हैं', mr: 'तुम्ही धोक्यात असू शकता', ta: 'நீங்கள் ஆபத்தில் இருக்கலாம்' },
  // v2.2 design spec subtitle: "Pick one. Each button does one thing."
  'em.subtitle':     { en: 'Pick one. Each button does one thing.', hi: 'एक चुनें। हर बटन एक काम करता है।', mr: 'एक निवडा. प्रत्येक बटण एक काम करते.', ta: 'ஒன்றைத் தேர்வு செய்யுங்கள். ஒவ்வொரு பட்டனும் ஒரு வேலை மட்டும் செய்யும்.' },
  'em.quickexit':    { en: 'Quick exit', hi: 'तुरंत बाहर', mr: 'त्वरित बाहेर', ta: 'உடனே வெளியேற' },
  'em.tapcall':      { en: 'Tap to open dialler', hi: 'डायलर खोलने के लिए टैप करें', mr: 'डायलर उघडण्यासाठी टॅप करा', ta: 'டயலரைத் திறக்க தட்டவும்' },
  'em.oneNumber':    { en: 'Police · ambulance · women\u2019s help — one number', hi: 'पुलिस · एम्बुलेंस · महिला मदद — एक नंबर' },
  'em.silent':       { en: 'Silent alert', hi: 'साइलेंट अलर्ट' },
  'em.silent.sub':   { en: 'Send an alert to my circle', hi: 'मेरे लोगों को अलर्ट भेजें', mr: 'विश्वासू व्यक्तींना अलर्ट पाठवा', ta: 'என் நம்பிக்கையானவர்களுக்கு அலர்ட் அனுப்ப' },
  'em.record':       { en: 'Record now', hi: 'अभी रिकॉर्ड करें' },
  'em.record.sub':   { en: 'Works without network', hi: 'बिना नेटवर्क काम करता है' },
  'em.officer':      { en: 'Officer card', hi: 'अधिकारी कार्ड' },
  'em.officer.sub':  { en: 'Show my rights', hi: 'मेरे अधिकार दिखाएँ' },
  'em.nearest':      { en: 'Nearest help', hi: 'नज़दीकी मदद' },
  'em.nearest.sub':  { en: 'Find services in Maps', hi: 'मैप में मदद खोजें', mr: 'नकाशात मदत शोधा', ta: 'Maps-இல் சேவைகளைத் தேட' },
  'em.powerTip':     { en: 'DHARA does not monitor emergencies and cannot send help for you. You make every call and press every send. Emergency SOS shortcuts vary by phone — check your device settings.', hi: 'तुरंत खतरा हो तो अपने फ़ोन से 112 पर कॉल करें। हर फ़ोन में इमरजेंसी SOS का तरीका अलग होता है, सेटिंग्स में देखें। DHARA इमरजेंसी पर नज़र नहीं रखता।', mr: 'तातडीचा धोका असल्यास फोनवरून 112 वर कॉल करा. SOS शॉर्टकट फोननुसार बदलतात; सेटिंग्ज तपासा. DHARA आपत्कालीन परिस्थितीवर लक्ष ठेवत नाही.', ta: 'DHARA அவசர நிலைகளைக் கண்காணிக்காது, உங்களுக்காக உதவி அனுப்பவும் முடியாது. ஒவ்வொரு அழைப்பையும் மெசேஜையும் நீங்களே செய்ய வேண்டும். அவசர SOS ஷார்ட்கட் ஒவ்வொரு போனிலும் வேறுபடும், உங்கள் ஃபோன் அமைப்புகளைப் பாருங்கள்.' },
  'em.safe':         { en: 'I\u2019m safe now', hi: 'अब मैं सुरक्षित हूँ', mr: 'आता मी सुरक्षित आहे', ta: 'நான் இப்போது பாதுகாப்பாக இருக்கிறேன்' },

  // ── Listening ────────────────────────────────────────────────────
  'listen.auto':     { en: 'auto', hi: 'अपने आप' },
  'listen.listening':{ en: 'LISTENING… release when done', hi: 'सुन रहे हैं… पूरा होने पर छोड़ें' },
  'listen.weheard':  { en: 'WE HEARD', hi: 'हमने सुना' },
  'listen.yes':      { en: 'Yes, that\u2019s right', hi: 'हाँ, सही है', mr: 'होय, बरोबर', ta: 'ஆம், சரிதான்' },
  'listen.edit':     { en: 'Edit', hi: 'बदलें', mr: 'संपादन', ta: 'திருத்து' },
  'listen.again':    { en: 'Say again', hi: 'फिर कहें', mr: 'पुन्हा सांगा', ta: 'மீண்டும் சொல்ல' },
  'listen.notstored':{ en: 'Your voice is not stored', hi: 'आपकी आवाज़ सेव नहीं होती' },
  'listen.hold':     { en: 'Hold the mic and speak', hi: 'माइक दबाकर बोलें' },

  // ── Action plan ──────────────────────────────────────────────────
  'ap.title':        { en: 'Your action plan', hi: 'अब आपको क्या करना है', mr: 'तुमची कृती योजना', ta: 'உங்கள் செயல் திட்டம்' },
  'ap.notright':     { en: 'Not right?', hi: 'सही नहीं?', mr: 'बरोबर नाही?', ta: 'சரியில்லையா?' },
  'ap.yourright':    { en: 'YOUR RIGHT', hi: 'आपका अधिकार', mr: 'तुमचा हक्क', ta: 'உங்கள் உரிமை' },
  'ap.inforce':      { en: 'In force', hi: 'लागू', mr: 'लागू', ta: 'நடைமுறையில் உள்ளது' },
  'ap.verified':     { en: 'Advocate reviewed', hi: 'वकील ने जाँचा', mr: 'वकिलाने पुनरावलोकित' },
  'ap.listen':       { en: 'Listen', hi: 'सुनें', mr: 'ऐका', ta: 'கேட்க' },
  'ap.question':     { en: 'ONE QUICK QUESTION', hi: 'एक छोटा सवाल', mr: 'एक छोटा प्रश्न', ta: 'ஒரு சின்னக் கேள்வி' },
  'ap.yes':          { en: 'Yes', hi: 'हाँ', mr: 'होय', ta: 'ஆம்' },
  'ap.no':           { en: 'No', hi: 'नहीं', mr: 'नाही', ta: 'இல்லை' },
  'ap.skip':         { en: 'Skip', hi: 'छोड़ें', mr: 'वगळा', ta: 'தவிர்' },
  'ap.whattodo':     { en: 'What to do now', hi: 'अब क्या करें', mr: 'आता काय करावे', ta: 'இப்போது என்ன செய்வது' },
  'ap.save':         { en: 'Save to My files (private)', hi: 'मेरी फ़ाइलों में सेव करें (निजी)' },
  'ap.checkedOn':    { en: 'Checked against current law on', hi: 'मौजूदा कानून के हिसाब से जाँचा गया' },
  'ap.notlawyer':    { en: 'This is legal information, not a lawyer\u2019s advice.', hi: 'यह कानूनी जानकारी है, वकील की सलाह नहीं।' },

  // ── My files ─────────────────────────────────────────────────────
  'mf.title':        { en: 'My files', hi: 'मेरी फ़ाइलें', mr: 'माझ्या फायली', ta: 'என் ஃபைல்கள்' },
  'mf.pin':          { en: 'Private to your account', hi: 'सिर्फ़ आपके अकाउंट में', mr: 'फक्त तुमच्या खात्यापुरते', ta: 'உங்கள் கணக்கில் மட்டும் தெரியும்' },
  'mf.active':       { en: 'Active', hi: 'चालू', mr: 'सक्रिय', ta: 'நடப்பவை' },
  'mf.evidence':     { en: 'Evidence', hi: 'सबूत', mr: 'पुरावा', ta: 'ஆதாரம்' },
  'mf.documents':    { en: 'Documents', hi: 'दस्तावेज़', mr: 'कागदपत्रे', ta: 'ஆவணங்கள்' },
  'mf.ontrack':      { en: 'On track', hi: 'सही राह पर' },
  'mf.namedby':      { en: 'Named by you', hi: 'नाम आपने दिया' },
  'mf.step':         { en: 'Step', hi: 'चरण', mr: 'पायरी', ta: 'படி' },
  'mf.nextstep':     { en: 'NEXT STEP', hi: 'अगला कदम', mr: 'पुढील पायरी', ta: 'அடுத்த படி' },
  'mf.due':          { en: 'DUE IN 3 DAYS', hi: '3 दिन में', mr: '3 दिवसांत', ta: '3 நாளில் செய்ய வேண்டும்' },
  'mf.draftit':      { en: 'Draft it', hi: 'ड्राफ्ट बनाएँ' },
  'mf.remind':       { en: 'Remind me', hi: 'याद दिलाएँ' },
  'mf.empty':        { en: 'No files yet', hi: 'अभी कोई फ़ाइल नहीं' },
  'mf.emptySub':     { en: 'Start a help journey and DHARA keeps it here, private and PIN-protected.', hi: 'मदद शुरू करें। DHARA इसे यहाँ PIN से सुरक्षित रखता है।' },

  // ── Me / profile ─────────────────────────────────────────────────
  'me.title':        { en: 'Me', hi: 'मैं', mr: 'मी', ta: 'நான்' },
  'me.guest':        { en: 'Guest', hi: 'मेहमान', mr: 'पाहुणा', ta: 'விருந்தினர்' },
  'me.language':     { en: 'Language', hi: 'भाषा', mr: 'भाषा', ta: 'மொழி' },
  'me.state':        { en: 'State', hi: 'राज्य', mr: 'राज्य', ta: 'மாநிலம்' },
  'me.history':      { en: 'Chat history', hi: 'चैट इतिहास', mr: 'गप्पा इतिहास', ta: 'பழைய சாட்கள்' },
  'me.saved':        { en: 'Saved answers', hi: 'सेव किए गए जवाब', mr: 'जतन उत्तरे', ta: 'சேமித்த பதில்கள்' },
  'me.advocate':     { en: 'Advocates', hi: 'वकील', mr: 'वकील', ta: 'வக்கீல்கள்' },
  'me.settings':     { en: 'Settings', hi: 'सेटिंग्स', mr: 'सेटिंग्ज', ta: 'அமைப்புகள்' },
  'me.editProfile':  { en: 'Edit profile', hi: 'प्रोफ़ाइल बदलें', mr: 'प्रोफाइल संपादित करा', ta: 'புரொஃபைலைத் திருத்த' },
  'me.trustedCircle':{ en: 'Trusted Circle', hi: 'भरोसेमंद लोग', mr: 'ट्रस्टेड सर्कल', ta: 'நம்பிக்கையானவர்கள்' },
  'me.safetyPhrase':{ en: 'Safety phrase & voice alert', hi: 'गुप्त वाक्य और आवाज़ अलर्ट', mr: 'सुरक्षा वाक्य आणि आवाज अलर्ट', ta: 'ரகசிய வாக்கியம் & குரல் அலர்ட்' },
  'me.familyJourney':{ en: 'Family Journey', hi: 'फ़ैमिली जर्नी', mr: 'फॅमिली जर्नी', ta: 'குடும்பப் பயணம்' },
  'me.notifications':{ en: 'Notifications', hi: 'सूचनाएँ', mr: 'सूचना', ta: 'அறிவிப்புகள்' },
  'me.privacy':      { en: 'Privacy & Security', hi: 'प्राइवेसी और सुरक्षा', mr: 'गोपनीयता आणि सुरक्षा', ta: 'தனியுரிமை & பாதுகாப்பு' },
  'me.help':         { en: 'Help & Support', hi: 'मदद और सपोर्ट', mr: 'मदत आणि समर्थन', ta: 'உதவி & சப்போர்ட்' },
  'me.tour':         { en: 'Take the app tour', hi: 'ऐप टूर देखें', mr: 'ॲपचा टूर पाहा', ta: 'ஆப் டூர் பார்க்க', te: 'యాప్ టూర్ చూడండి', bn: 'অ্যাপ ট্যুর দেখুন', kn: 'ಆ್ಯಪ್ ಟೂರ್ ನೋಡಿ', ml: 'ആപ്പ് ടൂർ കാണൂ', gu: 'ઍપ ટૂર જુઓ', pa: 'ਐਪ ਟੂਰ ਵੇਖੋ', ur: 'ایپ کا ٹور دیکھیں' },
  'me.signout':      { en: 'Sign out', hi: 'साइन आउट', mr: 'साइन आउट', ta: 'வெளியேறு' },
};

/** Translate a UI key for the given language code. Falls back to the app's word list, then to English. */
export function tr(key: string, lang: string): string {
  const m = UI[key];
  if (!m) return key;
  return m[lang] ?? translate(m.en, lang);
}
