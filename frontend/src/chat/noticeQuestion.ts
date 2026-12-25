/**
 * Carries a scanned notice into Ask: the question is put in the typing box and
 * the person sends it. Kept in memory, not in the page address, because it
 * holds names and amounts.
 */
export type ScannedNotice = {
  summary: string;
  material_facts?: Record<string, string | undefined>;
};

/** "What are my rights here, and what should I do now?" Needs a native check. */
const QUESTION: Record<string, string> = {
  en: 'What are my rights here, and what should I do now?',
  hi: 'इसमें मेरे क्या अधिकार हैं, और अब मुझे क्या करना चाहिए?',
  mr: 'यात माझे कोणते हक्क आहेत, आणि आता मी काय करावे?',
  ta: 'இதில் எனக்கு என்ன உரிமைகள் உள்ளன, இப்போது நான் என்ன செய்ய வேண்டும்?',
  te: 'ఇందులో నాకు ఏ హక్కులు ఉన్నాయి, ఇప్పుడు నేను ఏం చేయాలి?',
  bn: 'এতে আমার কী কী অধিকার আছে, আর এখন আমার কী করা উচিত?',
  gu: 'આમાં મારા કયા અધિકારો છે, અને હવે મારે શું કરવું જોઈએ?',
  kn: 'ಇದರಲ್ಲಿ ನನಗೆ ಯಾವ ಹಕ್ಕುಗಳಿವೆ, ಈಗ ನಾನು ಏನು ಮಾಡಬೇಕು?',
  ml: 'ഇതിൽ എനിക്ക് എന്തെല്ലാം അവകാശങ്ങളുണ്ട്, ഇപ്പോൾ ഞാൻ എന്ത് ചെയ്യണം?',
  pa: 'ਇਸ ਵਿੱਚ ਮੇਰੇ ਕੀ ਅਧਿਕਾਰ ਹਨ, ਅਤੇ ਹੁਣ ਮੈਨੂੰ ਕੀ ਕਰਨਾ ਚਾਹੀਦਾ ਹੈ?',
};

const MAX_SUMMARY = 600;

export function noticeQuestion(notice: ScannedNotice, lang: string): string {
  const summary = (notice.summary || '').trim();
  const short = summary.length > MAX_SUMMARY ? `${summary.slice(0, MAX_SUMMARY).trimEnd()}…` : summary;
  // The date and deadline are what an answer about time limits needs.
  const facts = [notice.material_facts?.date_of_issue, notice.material_facts?.deadline]
    .filter((f): f is string => !!f && !short.includes(f));
  return [short + (facts.length ? ` (${facts.join(', ')})` : ''), QUESTION[lang] ?? QUESTION.en]
    .filter(Boolean).join('\n\n');
}

let waiting: string | null = null;
export const handToAsk = (question: string) => { waiting = question; };
/** The question a scan left for Ask, once. */
export function takeForAsk(): string | null {
  const question = waiting;
  waiting = null;
  return question;
}
