// Provider verification on the web: the provider's application, the callables
// that change it, and document uploads (docs/provider-verification.md). The
// server decides everything: this module only reads the application and asks.
import { collection, onSnapshot, query, where, type Timestamp } from 'firebase/firestore';
import { FirebaseError } from 'firebase/app';
import { httpsCallable } from 'firebase/functions';
import { ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import { db, functions, storage } from './firebase';

export type DocumentKind = 'id_front' | 'id_back' | 'passport' | 'selfie' | 'ifu' | 'rccm' | 'qualification' | 'other';
export type ChangeItem = 'identity' | 'selfie' | 'business' | 'qualifications' | 'call_slots';
export type Requirement = ChangeItem | 'consent';
export type ApplicationStatus = 'draft' | 'awaiting_fee' | 'in_review' | 'changes_requested' | 'approved' | 'rejected' | 'closed' | 'revoked';

export type StoredDocument = { id: string; kind: DocumentKind; contentType: string; size: number };

export type Application = {
  id: string;
  status: ApplicationStatus;
  documents: StoredDocument[];
  callSlots: Date[];
  consented: boolean;
  missing: Requirement[];
  feeDueXof: number | null;
  reviewHours: number | null;
  reviewDueAt: Date | null;
  expiresAt: Date | null;
  warnedAt: Date | null;
  closedReason: string | null;
  // The change request to answer, only while changes are requested.
  changeRequest: { items: ChangeItem[]; message: string } | null;
  callTimesNeeded: boolean;
  // How far ahead call times may be, from now.
  callWindowHours: number;
  decidedAt: Date | null;
  decisionMessage: string | null;
  reapplyAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

// Same limits as the server (verification/requirements.js) and storage.rules.
export const DOCUMENT_LIMITS: Record<DocumentKind, number> = {
  id_front: 1, id_back: 1, passport: 1, selfie: 1, ifu: 1, rccm: 1, qualification: 5, other: 5,
};
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MIN_CALL_SLOTS = 2;
export const MAX_CALL_SLOTS = 3;
const CALL_SLOT_MIN_LEAD_MS = 60 * 60 * 1000;
const OPEN: ApplicationStatus[] = ['draft', 'awaiting_fee', 'in_review', 'changes_requested'];

const toDate = (value: unknown) => (value && typeof (value as Timestamp).toDate === 'function' ? (value as Timestamp).toDate() : null);

function toApplication(id: string, data: Record<string, unknown>): Application {
  const decision = data.decision as { at?: unknown; message?: string } | undefined;
  const requests = Array.isArray(data.changeRequests) ? (data.changeRequests as { items: ChangeItem[]; message: string }[]) : [];
  return {
    id,
    status: data.status as ApplicationStatus,
    documents: Array.isArray(data.documents) ? (data.documents as StoredDocument[]) : [],
    callSlots: Array.isArray(data.callSlots) ? data.callSlots.map(toDate).filter((date): date is Date => date !== null) : [],
    consented: Boolean(data.consentAt),
    missing: Array.isArray(data.missing) ? (data.missing as Requirement[]) : [],
    feeDueXof: typeof data.feeDueXof === 'number' ? data.feeDueXof : null,
    reviewHours: typeof data.reviewHours === 'number' ? data.reviewHours : null,
    reviewDueAt: toDate(data.reviewDueAt),
    expiresAt: toDate(data.expiresAt),
    warnedAt: toDate(data.warnedAt),
    closedReason: typeof data.closedReason === 'string' ? data.closedReason : null,
    changeRequest: data.status === 'changes_requested' ? requests.at(-1) ?? null : null,
    callTimesNeeded: data.callTimesNeeded !== false,
    // Drafts older than this field get it on their next save; a day is always allowed.
    callWindowHours: typeof data.callWindowHours === 'number' ? data.callWindowHours : 24,
    decidedAt: toDate(decision?.at),
    decisionMessage: decision?.message ?? null,
    reapplyAt: toDate(data.reapplyAt),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

// Calls back with the provider's open application, else their latest one, else
// null. Rules allow reading only one's own, so the query filters on uid.
export function watchApplication(uid: string, onChange: (application: Application | null) => void, onError: () => void) {
  const mine = query(collection(db, 'verificationApplications'), where('uid', '==', uid));
  return onSnapshot(mine, snapshot => {
    const all = snapshot.docs.map(item => toApplication(item.id, item.data()));
    const open = all.find(application => OPEN.includes(application.status));
    const latest = [...all].sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))[0];
    onChange(open ?? latest ?? null);
  }, onError);
}

type DraftChange = {
  documents?: { id: string; kind: DocumentKind }[];
  callSlots?: number[];
  consent?: boolean;
};
type SaveResult = { applicationId: string; status: ApplicationStatus; missing: Requirement[] };

export async function saveDraft(change: DraftChange): Promise<SaveResult> {
  return (await httpsCallable<DraftChange, SaveResult>(functions, 'saveVerificationDraft')(change)).data;
}

// `language` is the one notifications about this application use.
export async function submitApplication(language: string): Promise<{ status: ApplicationStatus }> {
  return (await httpsCallable<{ language: string }, { status: ApplicationStatus }>(functions, 'submitVerificationApplication')({ language })).data;
}

// The server's stable reason for a failed call, or a generic one.
export function failureReason(error: unknown): string {
  if (error instanceof FirebaseError) {
    const details = (error as FirebaseError & { details?: { reason?: string } }).details;
    if (details?.reason) return details.reason;
    if (error.code === 'functions/unavailable' || error.code === 'storage/retry-limit-exceeded') return 'network';
    if (error.code === 'storage/canceled') return 'canceled';
  }
  return 'generic';
}

export function newDocumentId(): string {
  return crypto.randomUUID().replaceAll('-', '');
}

// Starts uploading one file into the application's private folder.
export function uploadDocument(uid: string, applicationId: string, documentId: string, file: File): UploadTask {
  return uploadBytesResumable(ref(storage, `verification/${uid}/${applicationId}/${documentId}`), file, { contentType: file.type });
}

// Same rules as the server's parseCallSlots, so an invalid time is caught here
// instead of failing the whole save.
export function checkCallSlots(times: number[], maxHours: number, now = Date.now()): 'call_slots_invalid' | null {
  if (times.length > MAX_CALL_SLOTS || new Set(times).size !== times.length) return 'call_slots_invalid';
  const outOfRange = times.some(time => !Number.isFinite(time) || time - now < CALL_SLOT_MIN_LEAD_MS || time - now > maxHours * 60 * 60 * 1000);
  return outOfRange ? 'call_slots_invalid' : null;
}

export function checkFile(file: File): 'file_type' | 'file_size' | null {
  if (!ACCEPTED_TYPES.includes(file.type)) return 'file_type';
  if (file.size === 0 || file.size > MAX_FILE_BYTES) return 'file_size';
  return null;
}
