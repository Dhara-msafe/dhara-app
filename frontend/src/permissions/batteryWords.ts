/**
 * Android's own words on the battery pop-up's two buttons, by PHONE language.
 * The pop-up follows the phone's language, not DHARA's, so the helper screen
 * must show and name the word the person will really see (a phone in English
 * with DHARA in Telugu says "Allow").
 *
 * Source: Android's own word lists, "allow" / "deny" in
 * frameworks/base/core/res/res/values-<code>/strings.xml.
 */
export type SystemWords = { allow: string; deny: string };

const WORDS: Record<string, SystemWords> = {
  en: { allow: 'Allow', deny: 'Deny' },
  hi: { allow: 'अनुमति दें', deny: 'अस्वीकारें' },
  te: { allow: 'అనుమతించండి', deny: 'తిరస్కరించండి' },
  ta: { allow: 'அனுமதி', deny: 'நிராகரி' },
  kn: { allow: 'ಅನುಮತಿಸಿ', deny: 'ನಿರಾಕರಿಸಿ' },
  ml: { allow: 'അനുവദിക്കുക', deny: 'നിരസിക്കുക' },
  mr: { allow: 'अनुमती द्या', deny: 'नकार द्या' },
  bn: { allow: 'অনুমতি দিন', deny: 'অস্বীকার করুন' },
  gu: { allow: 'મંજૂરી આપો', deny: 'નકારો' },
  pa: { allow: 'ਆਗਿਆ ਦਿਓ', deny: 'ਅਸਵੀਕਾਰ ਕਰੋ' },
  or: { allow: 'ଅନୁମତି ଦିଅନ୍ତୁ', deny: 'ଅଗ୍ରାହ୍ୟ କରନ୍ତୁ' },
  as: { allow: 'অনুমতি দিয়ক', deny: 'প্ৰত্যাখ্যান কৰক' },
  ne: { allow: 'अनुमति दिनुहोस्', deny: 'अस्वीकार गर्नुहोस्' },
  ur: { allow: 'اجازت دیں', deny: 'مسترد کریں' },
};

/** Any other phone language: English, which most phones fall back to. */
export function systemWords(phoneLanguage: string | null | undefined): SystemWords {
  return WORDS[(phoneLanguage ?? 'en').toLowerCase().split(/[-_]/)[0]] ?? WORDS.en;
}
