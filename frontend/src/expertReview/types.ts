/** What the server sends for an expert review. The server decides who may see or do what. */
export type Kind = 'legal' | 'hr' | 'finance';
export type Line = 'receipts' | 'other' | 'payroll' | 'rent' | 'suppliers';
export const LINES: Line[] = ['receipts', 'other', 'payroll', 'rent', 'suppliers'];
export const MONEY_IN: Line[] = ['receipts', 'other'];
export interface Expert { name: string; kind: Kind; title: string; since: number; years: number; registration: string; region: string; code?: string }
export interface Point {
  id: string; topic: string; current: string; recommended: string; why: string; law: string; quote: string; page: number | null;
  source: 'checklist' | 'expert'; decision: 'keep' | 'leave_out' | null;
}
export interface Cash { currency: string; start: string; opening: number; lines: Record<Line, number[]>; assumptions: string }
export interface Review {
  id: string; rev: number; kind: Kind; title: string; prepared_for: string; other_side: string; party: 'supplier' | 'buyer' | null; region: string;
  state: 'draft' | 'sent' | 'accepted' | 'returned' | 'signed'; returned_reason: string; role: 'client' | 'expert'; client_name: string; ask: string;
  document: { name: string; type: string; pages: number; pages_read: number } | null; cash: Cash | null; expert: Expert | null;
  rows: Point[]; note: string; to_do: ('undecided' | 'note')[]; signoff: (Expert & { at: string; digest: string }) | null; intact: boolean | null;
}
export interface ReviewRow { id: string; kind: Kind; title: string; state: Review['state']; prepared_for: string; role: 'client' | 'expert'; expert_name: string | null }
export interface Options { listed: Kind[]; regions: string[]; currency: string; weeks: number; checklist_approved_by: string | null; admin?: boolean }
export interface MyExpert extends Expert { status: 'pending' | 'verified' | 'rejected'; checked_note: string; code: string }
