import { doc, onSnapshot, type Timestamp } from 'firebase/firestore';
import { COLLECTIONS, db } from '../config/firebase';

/** A provider's badge. Written only by Cloud Functions; absent means not verified. */
export interface VerifiedProvider {
  verifiedAt: Date;
}

export function subscribeToVerifiedProvider(
  providerId: string,
  onUpdate: (badge: VerifiedProvider | null) => void,
  onError: (error: Error) => void,
): () => void {
  return onSnapshot(doc(db, COLLECTIONS.VERIFIED_PROVIDERS, providerId), (snapshot) => {
    const data = snapshot.data();
    onUpdate(data ? { verifiedAt: (data.verifiedAt as Timestamp).toDate() } : null);
  }, onError);
}
