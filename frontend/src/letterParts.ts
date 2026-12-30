/** The pieces every letter is built from (drafts.ts, cyber/letters.ts). */

export type DraftField = {
  key: string;
  label: string;
  placeholder: string;
  keyboard?: 'default' | 'numeric';
  multiline?: boolean;
};

export type LetterSpec<T extends string = string> = {
  type: T;
  title: string;
  subtitle: string;
  icon: 'card-outline' | 'home-outline' | 'briefcase-outline' | 'shield-outline' | 'cart-outline'
    | 'cash-outline' | 'document-text-outline' | 'search-outline' | 'people-outline' | 'heart-outline';
  /** police: goes with, or instead of, a police complaint. */
  group: 'notice' | 'police';
  /** Someone in the same home may look at this phone: the letter is not kept
   *  in the notice history, and its file name does not say what it is. */
  keepOffDevice?: boolean;
  /** Boxes without which the letter means nothing: asked for before it is made. */
  required?: string[];
  /** The deadline the user must respect — shown prominently before they draft */
  deadline: string;
  fields: DraftField[];
  build: (v: Record<string, string>) => string;
  /** What the person does with the finished notice. Shown beside the letter,
   *  never inside it, so it is not copied or printed for the other side. */
  howToSend: string[];
  /** A date check on what was typed, e.g. the last day to send. */
  dateCheck?: (v: Record<string, string>) => { late: boolean; text: string } | null;
};

export const today = () =>
  new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

export const val = (v: Record<string, string>, k: string, fallback = '____________') =>
  (v[k] || '').trim() || fallback;

/** 150000 becomes 1,50,000. Anything that is not a plain number stays as typed. */
export const money = (v: Record<string, string>, k: string) => {
  const typed = (v[k] || '').trim().replace(/^(₹|rs\.?)\s*/i, '');
  return /^\d+$/.test(typed) ? Number(typed).toLocaleString('en-IN') : typed || '______';
};

export const longDate = (d: Date) =>
  d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

/** Numbered paragraphs. One that has nothing to say is left out, so a letter
 *  never states something the person did not tell us. */
export const numbered = (parts: (string | false)[]) =>
  parts.filter(Boolean).map((p, i) => `${i + 1}. ${p}`).join('\n\n');

export const given = (v: Record<string, string>, k: string) => (v[k] || '').trim().replace(/[.\s]+$/, '');

/** "Label: answer" on its own line, or nothing. */
export const detail = (v: Record<string, string>, label: string, k: string, before = '\n   ') =>
  given(v, k) ? `${before}${label}: ${given(v, k)}` : '';

export const attached = (v: Record<string, string>) =>
  !!given(v, 'papers') && `Copies attached: ${given(v, 'papers')}.`;

export const signed = (v: Record<string, string>) => `Yours faithfully,

Signature: ____________
${val(v, 'sender_name')}`;
