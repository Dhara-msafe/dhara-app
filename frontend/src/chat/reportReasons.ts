/** Reasons on the "Report this answer" sheet. Keys match backend/api/answer_reports_router.py. */
export type ReportReason = 'wrong' | 'harmful' | 'offensive' | 'other';

export const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: 'wrong', label: 'It is wrong or out of date' },
  { key: 'harmful', label: 'It could harm someone' },
  { key: 'offensive', label: 'It is offensive' },
  { key: 'other', label: 'Something else' },
];

export type ReportKind = 'answer' | 'draft' | 'scan' | 'translation';

export const REPORT_WORDS: Record<ReportKind, { link: string; title: string; thanks: string; sees: string }> = {
  answer: { link: 'Report this answer', title: 'What is wrong with this answer?', thanks: 'Thank you. Our team will check this answer.', sees: 'The DHARA team will see your question, this answer and your note.' },
  draft: { link: 'Report this draft', title: 'What is wrong with this draft?', thanks: 'Thank you. Our team will check this draft.', sees: 'The DHARA team will see this whole draft, with the names and details in it, and your note.' },
  scan: { link: 'Report this result', title: 'What is wrong with this result?', thanks: 'Thank you. Our team will check this result.', sees: 'The DHARA team will see what DHARA wrote about your paper, and your note. The photo is not sent.' },
  translation: { link: 'Report this translation', title: 'What is wrong with this translation?', thanks: 'Thank you. Our team will check this translation.', sees: 'The DHARA team will see what was said, this translation and your note.' },
};
