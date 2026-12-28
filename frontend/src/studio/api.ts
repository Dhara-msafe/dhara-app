/**
 * Client for Advocate Studio (/api/studio, backend/api/advocate_studio_router.py).
 *
 * The server works out everything that matters: what is checked, stale, blocked
 * or ready. The app only shows it. Each write sends the revision it was made on.
 */
import { API_BASE } from '@/src/auth';
import { uploadForm } from '@/src/utils/upload';

export type StageKey = 'instructions' | 'documents' | 'facts' | 'research' | 'draft' | 'review';
export type DocKind = 'document' | 'contract' | 'judgment' | 'order' | 'correspondence' | 'evidence';
export type FactState = 'client' | 'excluded' | 'source_changed' | 'mismatch' | 'unchecked' | 'checked';
export type CheckValue = 'yes' | 'no' | 'not_checked';
export type CheckKey = 'exists' | 'quote' | 'supports' | 'in_force' | 'treatment';

export interface Passage { n: number; page: number; text: string }
export interface Stage { key: StageKey; title: string; done: boolean; next: boolean; blockers: string[] }
export interface Instructions {
  client?: string; role?: string; opponent?: string; story?: string; objective?: string; state?: string; forum?: string;
  incident_date?: string | null; transaction_date?: string | null; assessment_date?: string | null; acknowledged?: boolean;
}
export interface StudioDoc {
  id: string; label: string; title: string; kind: DocKind; version: number; status: 'read' | 'partial' | 'unreadable';
  pages_total: number; pages_read: number; unread_pages: number[]; included: boolean; exclude_reason: string | null;
  acknowledged: boolean; source: 'file' | 'typed';
  /** Pages that are pictures: still to read, read from the scan, and read but unsure. */
  to_scan: number[]; scanned_pages: number[]; weak_pages: number[];
  file: { name: string; type: string } | null; section: string | null;
}
export interface Fact {
  id: string; text: string; topic: string | null; doc_id: string | null; passage: number | null; page: number | null;
  quote: string; state: FactState; missing: string[]; checked_by: string | null;
}
export interface Position { fact_id: string | null; reason: string; by_name: string; at: string }
export interface Conflict { topic: string; fact_ids: string[]; position: Position | null; withdrawn: boolean; history: Position[] }
export interface ChronologyRow {
  date: string; fact_id: string; text: string; source: string; state: FactState; disputed: boolean; when: 'past' | 'today' | 'future' | null;
}
export interface Authority {
  id: string; kind: string; citation: string; proposition: string; stance: 'for' | 'against'; quote: string; note: string;
  source_url: string | null; date_warning: string | null; checks: Record<CheckKey, CheckValue>;
}
export interface SearchRun { id: string; query: string; at: string; outcome: 'results' | 'empty' | 'error'; count: number; searched: string[] }
export interface SearchHit {
  act_name: string; section: string; heading: string; text: string; source_url: string; jurisdiction: string;
  warning: string | null; date_warning: string | null;
}
export interface Order {
  id: string; doc_id: string; passage: number; page: number; text: string; interval: string | null; suggested_party: string | null;
  party: string | null; received_date: string | null;
  task: null | { title: string; owner: string; date: string; done_at: string | null; state: 'done' | 'confirmed' | 'reconfirm' };
}
export interface Decision { action: string; reason: string; text: string | null; by_name: string; at: string }
export interface Finding {
  id: string; name: string; severity: 'high' | 'medium' | 'low'; result: 'found' | 'missing' | 'cannot_say'; passages: Passage[];
  question: string; proposal: string; decision: Decision | null; history: Decision[];
}
export interface Contract {
  doc_id: string; party: 'supplier' | 'buyer'; schedules_read: boolean; playbook_version: string; playbook_approved_by: string | null;
  findings: Finding[]; stale: boolean; open: number; reviewed: boolean; reviewed_by: string | null;
}
export type CitationStatus = 'match' | 'number_only' | 'chosen' | 'name_only' | 'names_differ' | 'wrong_case' | 'wrong_number' | 'wrong_year'
  | 'several' | 'not_found' | 'other_court' | 'no_name';
export type CitationState = 'open' | 'verified' | 'rejected' | 'recheck';
export interface RealCase { id: string; name: string; scr: string; neutral: string; date: string; judges: string; url: string }
export interface CitationQuote {
  text: string; result: 'exact' | 'differs' | 'not_found' | 'too_short' | null; page: number | null; against_name?: string;
  differences: { quoted: string; judgment: string }[];
}
export interface Citation {
  id: string; title: string; name: string; status: CitationStatus; was?: CitationStatus; looked_up_well: boolean; case: RealCase | null; candidates: RealCase[];
  quotes: CitationQuote[]; places: { where: 'memorandum' | 'authority' | 'document'; id?: string; page?: number }[];
  state: CitationState; must_verify: boolean;
  check: null | { by_name: string; bar_number: string | null; at: string; how: string | null; treatment: boolean; note: string };
}
export type AskStage = 'search' | 'open' | 'write' | 'check';
export interface AnswerPoint {
  text: string; support: 'yes' | 'partly' | 'unchecked'; sources: { case: RealCase; quote: string; page: number }[];
}
export interface AskedQuestion {
  id: string; question: string; asked: string; use_ai: boolean; at: string; stage: AskStage | 'done' | 'failed'; error: string | null;
  result: null | {
    queries: string[]; how: ('words' | 'meaning')[]; for: AnswerPoint[]; against: AnswerPoint[]; gaps: string[]; dropped: number; unopened: number;
    model: string | null; check_model: string | null; cases: (RealCase & { summary: string; passages: { page: number; text: string }[] })[];
  };
}
export interface AskedQuestions { ready: boolean; ai: boolean; place: string; items: AskedQuestion[] }
export type NoteLabel = 'facts' | 'submission' | 'issue' | 'reasoning' | 'holding' | 'remark' | 'outcome';
export interface Annotation {
  id: string; doc_id: string; passage: number; page: number; quote: string; label: NoteLabel | null; note: string; bookmark: boolean; stale: boolean;
}
export interface Handover {
  id: string; doc_ids: string[]; include_memo: boolean; recipient: string; purpose: string; ends_on: string;
  consent: null | { by_name: string; how: string; at: string };
  state: 'revoked' | 'ended' | 'needs_consent' | 'consent_cleared' | 'needs_review' | 'ready';
}
export interface Matter {
  id: string; title: string; client_ref: string | null; rev: number; is_owner: boolean;
  reviewers: { user_id: string; name: string }[];
  stages: Stage[]; gaps: string[]; instructions: Instructions; documents: StudioDoc[]; facts: Fact[]; conflicts: Conflict[];
  chronology: ChronologyRow[];
  research: { scope_note: string; gaps_note: string; issues: { id: string; text: string }[]; authorities: Authority[]; runs: SearchRun[] };
  draft: null | { text: string; built_at: string; edited_at: string | null; previous: string | null; stale: boolean; changed: string[]; unmatched: string[]; blanks: string[] };
  review: null | { by_name: string; at: string; note: string; current: boolean; changed: string[] };
  citations: {
    at: string | null; list: { count: number; last_decided: string } | null; more: boolean; run_needed: boolean; documents_changed: boolean; items: Citation[];
  };
  orders: Order[]; hearings: { id: string; date: string; court: string; purpose: string }[];
  contracts: Contract[]; annotations: Annotation[]; handovers: Handover[];
}
export interface MatterRow {
  id: string; title: string; client_ref: string | null; is_owner: boolean; done: number; total: number; next: string | null; state?: string;
}
export interface DiaryRow {
  matter_id: string; matter: string; type: 'task' | 'hearing'; id: string; date: string; title: string; detail: string;
  state: 'done' | 'confirmed' | 'reconfirm' | null;
}

export class StudioError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const root = `${API_BASE}/api/studio`;

export async function read(res: Response): Promise<any> {
  const body = await res.json().catch(() => null);
  if (res.ok) return body;
  const detail = typeof body?.detail === 'string' ? body.detail : 'Something went wrong. Try again.';
  throw new StudioError(detail, res.status);
}

export async function reach(go: () => Promise<Response>): Promise<Response> {
  try { return await go(); } catch { throw new StudioError('No connection. Nothing was saved. Try again.', 0); }
}

export async function studio<T = Matter>(token: string, method: string, path: string, body?: unknown, rev?: number): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (rev) headers['X-Studio-Rev'] = String(rev);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return read(await reach(() => fetch(root + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })));
}

export async function uploadDocument(
  token: string, matterId: string, rev: number, file: { uri: string; name: string; type: string },
  fields: { kind: DocKind; lang: string; section: string; replaces?: string },
): Promise<Matter> {
  return read(await reach(() => uploadForm(`${root}/matters/${matterId}/documents`, file, {
    fields,
    headers: { Authorization: `Bearer ${token}`, 'X-Studio-Rev': String(rev) },
  })));
}

export const documentFile = (matterId: string, docId: string) => `/matters/${matterId}/documents/${docId}/file`;

/** An address an <Image> can show. The phone app fetches it itself, with the token. */
export async function fetchFile(token: string, path: string, type: string): Promise<string> {
  const { Platform } = await import('react-native');
  if (Platform.OS !== 'web') return root + path;
  const res = await reach(() => fetch(root + path, { headers: { Authorization: `Bearer ${token}` } }));
  if (!res.ok) await read(res);
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
}

export const downloadZip = (token: string, path: string, name: string) => saveFile(token, path, name, 'application/zip');

/** Save a file to the device. The server's own reason is shown if it says no. */
export const saveFile = (token: string, path: string, name: string, type: string) => saveUrl(token, root + path, name, type);

export async function saveUrl(token: string, url: string, name: string, type: string): Promise<void> {
  const headers = { Authorization: `Bearer ${token}` };
  const { Platform } = await import('react-native');
  if (Platform.OS === 'web') {
    const res = await reach(() => fetch(url, { headers }));
    if (!res.ok) await read(res);
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
    return;
  }
  const [fs, Sharing] = await Promise.all([import('expo-file-system/legacy'), import('expo-sharing')]);
  const uri = `${fs.cacheDirectory}${name.replace(/[^\p{L}\p{N}._-]+/gu, '_')}`;
  const got = await fs.downloadAsync(url, uri, { headers }).catch(() => { throw new StudioError('No connection. Try again.', 0); });
  try {
    if (got.status !== 200) {
      const detail = await fs.readAsStringAsync(got.uri).then((t) => JSON.parse(t).detail).catch(() => null);
      throw new StudioError(typeof detail === 'string' ? detail : 'The file could not be made. Try again.', got.status);
    }
    if (!(await Sharing.isAvailableAsync())) throw new StudioError('This phone cannot save files.', 0);
    await Sharing.shareAsync(got.uri, { mimeType: type, dialogTitle: name });
  } finally {
    // Client papers should not stay behind in the app's cache.
    await fs.deleteAsync(got.uri, { idempotent: true }).catch(() => {});
  }
}
