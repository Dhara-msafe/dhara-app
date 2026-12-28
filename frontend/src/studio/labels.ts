/** The words shown for the server's values, in one place. */
import type { CheckKey, CheckValue, DocKind, FactState, Handover, NoteLabel, StageKey, StudioDoc } from './api';

type Tone = 'info' | 'warn' | 'good' | 'bad' | 'plain';

export const KINDS: { value: DocKind; label: string }[] = [
  { value: 'document', label: 'Document' }, { value: 'order', label: 'Court order' }, { value: 'contract', label: 'Contract' },
  { value: 'correspondence', label: 'Letter or message' }, { value: 'judgment', label: 'Judgment' },
  { value: 'evidence', label: 'Photo or other evidence' },
];

export type LangCode = 'en' | 'hi' | 'mr' | 'bn' | 'ta' | 'te' | 'kn' | 'ml' | 'gu' | 'pa' | 'or' | 'as' | 'ur';
export const LANGUAGES: { value: LangCode; label: string }[] = [
  { value: 'en', label: 'English' }, { value: 'hi', label: 'हिन्दी' }, { value: 'mr', label: 'मराठी' }, { value: 'bn', label: 'বাংলা' },
  { value: 'ta', label: 'தமிழ்' }, { value: 'te', label: 'తెలుగు' }, { value: 'kn', label: 'ಕನ್ನಡ' }, { value: 'ml', label: 'മലയാളം' },
  { value: 'gu', label: 'ગુજરાતી' }, { value: 'pa', label: 'ਪੰਜਾਬੀ' }, { value: 'or', label: 'ଓଡ଼ିଆ' }, { value: 'as', label: 'অসমীয়া' }, { value: 'ur', label: 'اردو' },
];
export const kindLabel = (k: DocKind) => KINDS.find((x) => x.value === k)?.label ?? 'Document';

export const FACT: Record<FactState, { label: string; tone: Tone }> = {
  checked: { label: 'Checked', tone: 'good' }, unchecked: { label: 'To check', tone: 'warn' },
  mismatch: { label: 'Does not match source', tone: 'bad' }, source_changed: { label: 'Source changed', tone: 'bad' },
  client: { label: 'Client says', tone: 'info' }, excluded: { label: 'Source left out', tone: 'plain' },
};

export const DOC_STATUS: Record<StudioDoc['status'], { label: string; tone: Tone }> = {
  read: { label: 'Read', tone: 'good' }, partial: { label: 'Partly read', tone: 'warn' }, unreadable: { label: 'No text yet', tone: 'bad' },
};

export const CHECKS: { key: CheckKey; label: string }[] = [
  { key: 'exists', label: 'It exists, and I opened the official source' },
  { key: 'quote', label: 'The quoted words are exact' },
  { key: 'supports', label: 'It supports the point I am making' },
  { key: 'in_force', label: 'It was in force on the relevant date' },
  { key: 'treatment', label: 'I checked if it was changed, overruled or doubted' },
];
export const CHECK_VALUES: { value: CheckValue; label: string }[] = [
  { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'not_checked', label: 'Not checked' },
];

export const NOTE_LABELS: { value: NoteLabel; label: string }[] = [
  { value: 'facts', label: 'Facts' }, { value: 'submission', label: 'Argument by a party' }, { value: 'issue', label: 'Issue' },
  { value: 'reasoning', label: 'Reasoning' }, { value: 'holding', label: 'Holding' }, { value: 'remark', label: 'Passing remark' },
  { value: 'outcome', label: 'Outcome' },
];

export const HANDOVER: Record<Handover['state'], { label: string; tone: Tone }> = {
  ready: { label: 'Ready to hand over', tone: 'good' }, needs_consent: { label: 'Needs consent', tone: 'warn' },
  consent_cleared: { label: 'Changed since consent. Ask again', tone: 'bad' }, needs_review: { label: 'Memorandum needs review', tone: 'warn' },
  ended: { label: 'End date passed', tone: 'plain' }, revoked: { label: 'Stopped', tone: 'plain' },
};

export type SectionKey = StageKey | 'orders' | 'contracts' | 'judgments' | 'handover' | 'history';
export const SECTION_TITLES: Record<SectionKey, string> = {
  instructions: 'Instructions', documents: 'Documents', facts: 'Facts and dates', research: 'Research', draft: 'Memorandum',
  review: 'Review and export', orders: 'Orders and tasks', contracts: 'Contract review', judgments: 'Judgment reader',
  handover: 'Evidence handover', history: 'History',
};
