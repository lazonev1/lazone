// The reviewer's calls (docs/provider-verification.md, "Review operations").
// Reviewers read nothing from Firestore directly: these functions check the
// `reviewer` claim, and log every document opened.
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import type { ApplicationStatus, DocumentKind } from './verification';

export type Check = 'identity' | 'selfie' | 'business' | 'qualifications' | 'call';
export type CheckResult = 'pass' | 'fail' | 'changes';
export type ChangeItem = 'identity' | 'selfie' | 'business' | 'qualifications' | 'call_slots';
type Holder = { name: string; mine: boolean } | null;

export type QueueItem = {
  id: string; status: ApplicationStatus; name: string; category: string | null;
  submittedAt: number | null; reviewDueAt: number | null; dueSoonAt: number | null; expiresAt: number | null;
  callSlots: number[]; reviewer: Holder; own: boolean;
};
export type Queue = { inReview: QueueItem[]; changesRequested: QueueItem[]; awaitingFee: QueueItem[]; missedLast30Days: number };

// A provider with a badge, found again to revoke it.
export type VerifiedItem = Pick<QueueItem, 'id' | 'status' | 'name' | 'category' | 'reviewer' | 'own'> & { verifiedAt: number };

export type HistoryEntry = {
  action: string; at: number; actor: 'system' | 'provider' | 'reviewer'; name: string;
  note: string | null; subject: string | null; result: CheckResult | null;
};
export type ReviewDocument = { id: string; kind: DocumentKind; contentType: string; size: number; opened: boolean };
export type Review = {
  id: string; status: ApplicationStatus;
  provider: {
    name: string; businessName: string | null; profession: string | null; services: string[];
    phone: string | null; phoneConfirmed: boolean; dob: number | null;
  };
  category: string | null;
  documents: ReviewDocument[];
  callSlots: number[];
  fee: { source: 'payment' | 'waiver'; amountXof: number } | null;
  feeDueXof: number | null;
  submittedAt: number | null; reviewDueAt: number | null; dueSoonAt: number | null; expiresAt: number | null;
  changeRequests: { at: number; items: ChangeItem[]; message: string }[];
  changeRequestsLeft: number;
  applicableChecks: Check[];
  checks: Partial<Record<Check, { result: CheckResult; note: string; at: number }>>;
  unansweredCalls: number;
  reviewer: Holder;
  decision: { result: 'approved' | 'rejected' | 'revoked'; message: string | null; at: number; fraud: boolean } | null;
  history: HistoryEntry[];
};

export type Action =
  | { action: 'claim'; takeOver?: boolean }
  | { action: 'release' | 'record_missed_call' | 'approve' }
  | { action: 'waive_fee'; note: string }
  | { action: 'record_check'; check: Check; result: CheckResult; note: string }
  | { action: 'request_changes'; message: string }
  | { action: 'reject'; message: string; fraud: boolean }
  | { action: 'revoke'; message: string };

export const CHECK_DOCUMENTS: Record<Check, DocumentKind[]> = {
  identity: ['id_front', 'id_back', 'passport'],
  selfie: ['selfie'],
  business: ['ifu', 'rccm'],
  qualifications: ['qualification', 'other'],
  call: [],
};
// What the provider is asked for when a check needs changes.
export const changeItem = (check: Check): ChangeItem => (check === 'call' ? 'call_slots' : check);

const call = <Input, Output>(name: string) => async (input: Input) =>
  (await httpsCallable<Input, Output>(functions, name)(input)).data;

export const loadQueue = call<void, Queue>('getVerificationQueue');
export const loadVerified = call<{ before?: number }, { items: VerifiedItem[]; more: boolean }>('getVerifiedProviders');
export const loadReview = call<{ applicationId: string }, Review>('getVerificationReview');
export const openDocument = call<{ applicationId: string; documentId: string }, { url: string; contentType: string }>('getVerificationDocumentUrl');
export const act = call<Action & { applicationId: string }, { status: ApplicationStatus }>('reviewerAction');
