/** Reasons on the "Report this answer" sheet. Keys match backend/api/answer_reports_router.py. */
export type ReportReason = 'wrong' | 'harmful' | 'offensive' | 'other';

export const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: 'wrong', label: 'It is wrong or out of date' },
  { key: 'harmful', label: 'It could harm someone' },
  { key: 'offensive', label: 'It is offensive' },
  { key: 'other', label: 'Something else' },
];
