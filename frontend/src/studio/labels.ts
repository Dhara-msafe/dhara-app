/** The words shown for the server's values, in one place. */
import type { AskStage, CheckKey, CheckValue, CitationState, CitationStatus, DocKind, FactState, Handover, NoteLabel, StageKey, StudioDoc } from './api';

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

export const CITATION: Record<CitationStatus, { text: string; tone: Tone }> = {
  match: { text: 'Found. The number and the names belong to the same reported case.', tone: 'good' },
  number_only: { text: 'Found by its number. No case name is written beside it, so check that this is the case you mean.', tone: 'info' },
  chosen: { text: 'You chose this reported case.', tone: 'info' },
  name_only: { text: 'A reported case has these names and year. DHARA cannot check SCC or AIR numbers, so check the number yourself.', tone: 'info' },
  names_differ: { text: 'The number is real, but one of the names is different. Compare them.', tone: 'warn' },
  wrong_case: { text: 'This number belongs to a different case, shown below.', tone: 'bad' },
  wrong_number: { text: 'This case is real, but its official number is different.', tone: 'bad' },
  wrong_year: { text: 'The nearest case with these names is from another year.', tone: 'bad' },
  several: { text: 'More than one reported case fits.', tone: 'warn' },
  not_found: { text: 'Not found in the reported Supreme Court judgments. It may be unreported, or it may not exist. Do not rely on it until you have opened the judgment.', tone: 'bad' },
  other_court: { text: 'Not checked. DHARA has Supreme Court judgments only. Open this one yourself.', tone: 'warn' },
  no_name: { text: 'Not checked. DHARA needs both names, or an official number, to look it up.', tone: 'warn' },
};
export const CITE_STATE: Record<CitationState, { label: string; tone: Tone }> = {
  open: { label: 'Not verified', tone: 'warn' }, verified: { label: 'Verified', tone: 'good' },
  rejected: { label: 'Do not use', tone: 'bad' }, recheck: { label: 'Verify again', tone: 'warn' },
};
export const QUOTE_RESULT: Record<'exact' | 'differs' | 'not_found' | 'too_short' | 'none', { label: string; tone: Tone }> = {
  exact: { label: 'Word for word the same', tone: 'good' }, differs: { label: 'Not the same as the judgment', tone: 'bad' },
  not_found: { label: 'Not found in the judgment', tone: 'bad' }, too_short: { label: 'Too short to compare', tone: 'plain' },
  none: { label: 'Not compared yet', tone: 'warn' },
};
export type CiteSource = 'court_site' | 'certified_copy' | 'law_report' | 'paid_service';
export const CITE_SOURCES: { value: CiteSource; label: string }[] = [
  { value: 'court_site', label: "Court's website" }, { value: 'certified_copy', label: 'Certified copy' },
  { value: 'law_report', label: 'Printed law report' }, { value: 'paid_service', label: 'Paid research service' },
];

/** What is happening while an answer is made, in order. */
export const ASK_STEPS: { stage: AskStage; label: string; ai?: boolean }[] = [
  { stage: 'search', label: 'Searching the judgments' }, { stage: 'open', label: 'Opening the full judgments' },
  { stage: 'write', label: 'Writing the answer from them', ai: true }, { stage: 'check', label: 'Checking every quote and case', ai: true },
];

export type SectionKey = StageKey | 'citations' | 'orders' | 'contracts' | 'judgments' | 'handover' | 'history' | 'ask';
export const SECTION_TITLES: Record<SectionKey, string> = {
  instructions: 'Instructions', documents: 'Documents', facts: 'Facts and dates', research: 'Research', draft: 'Memorandum',
  review: 'Review and export', citations: 'Citation check', orders: 'Orders and tasks', contracts: 'Contract review', judgments: 'Judgment reader',
  handover: 'Evidence handover', history: 'History', ask: 'Ask the judgments',
};
