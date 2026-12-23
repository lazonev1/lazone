// Payments on the web: the provider's ledger entries and the callable that
// starts a payment (docs/provider-verification.md, "Payment"). Independent of
// verification: a purpose is just { type, id }.
import { collection, onSnapshot, query, where, type Timestamp } from 'firebase/firestore';
import { FirebaseError } from 'firebase/app';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';

export type Purpose = { type: 'verification'; id: string };
export type Carrier = 'mtn' | 'moov' | 'celtiis';
export type PaymentStatus = 'pending' | 'approved' | 'declined' | 'canceled' | 'expired';

export type Payment = {
  reference: string;
  purpose: Purpose;
  attempt: number;
  amountXof: number;
  status: PaymentStatus;
  channel: 'payment_request' | 'hosted_page' | null;
  carrier: Carrier | null;
  phone: string | null;
  transactionId: number | null;
  payerName: string | null; // as FedaPay gives it
  // Paid with FedaPay's sandbox: no real money moved.
  test: boolean;
  createdAt: Date | null;
  approvedAt: Date | null;
  lastRequestAt: Date | null;
};

export const CARRIERS: Carrier[] = ['mtn', 'moov', 'celtiis'];
// Same as the server (payments/config.js): one request every 20 seconds.
export const REQUEST_MIN_INTERVAL_MS = 20 * 1000;

const toDate = (value: unknown) => (value && typeof (value as Timestamp).toDate === 'function' ? (value as Timestamp).toDate() : null);
const str = (value: unknown) => (typeof value === 'string' ? value : null);

function toPayment(reference: string, data: Record<string, unknown>): Payment {
  return {
    reference,
    purpose: data.purpose as Purpose,
    attempt: Number(data.attempt) || 1,
    amountXof: Number(data.amountXof) || 0,
    status: data.status as PaymentStatus,
    channel: (str(data.channel) as Payment['channel']) ?? null,
    carrier: (str(data.carrier) as Carrier | null) ?? null,
    phone: str(data.phone),
    transactionId: Number(data.fedapayTransactionId) || null,
    payerName: str(data.payerName),
    test: data.fedapayMode === 'momo_test',
    createdAt: toDate(data.createdAt),
    approvedAt: toDate(data.approvedAt),
    lastRequestAt: toDate(data.lastRequestAt),
  };
}

// The provider's payments, newest attempt first. Rules allow reading only one's
// own, so the query filters on uid.
export function watchPayments(uid: string, onChange: (payments: Payment[]) => void, onError: () => void) {
  const mine = query(collection(db, 'payments'), where('uid', '==', uid));
  return onSnapshot(mine, snapshot => {
    const all = snapshot.docs.map(item => toPayment(item.id, item.data()));
    all.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    onChange(all);
  }, onError);
}

// acceptNoRefund: the provider ticked the no-refund rule; the server records it.
type StartRequest =
  | { purpose: Purpose; channel: 'payment_request'; carrier: Carrier; phone: string; acceptNoRefund: true }
  | { purpose: Purpose; channel: 'hosted_page'; acceptNoRefund: true };
type StartResult = { reference: string; status: PaymentStatus; url?: string };

export async function startPayment(request: StartRequest): Promise<StartResult> {
  return (await httpsCallable<StartRequest, StartResult>(functions, 'startPayment')(request)).data;
}

// The server's stable reason for a failed call, or a generic one.
export function paymentFailure(error: unknown): string {
  if (error instanceof FirebaseError) {
    const details = (error as FirebaseError & { details?: { reason?: string } }).details;
    if (details?.reason) return details.reason;
    if (error.code === 'functions/unavailable') return 'network';
  }
  return 'generic';
}
