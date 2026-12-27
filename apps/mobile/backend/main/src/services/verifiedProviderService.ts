import { doc, onSnapshot, type Timestamp } from 'firebase/firestore';
import { COLLECTIONS, db } from '../config/firebase';

/** What LaZone checked. Written only by Cloud Functions; absent means not verified. */
export interface VerifiedProvider {
  checks: string[];
  categories: string[];
  verifiedAt: Date;
}

export function subscribeToVerifiedProvider(
  providerId: string,
  onUpdate: (badge: VerifiedProvider | null) => void,
  onError: (error: Error) => void,
): () => void {
  return onSnapshot(doc(db, COLLECTIONS.VERIFIED_PROVIDERS, providerId), (snapshot) => {
    const data = snapshot.data();
    onUpdate(data ? {
      checks: data.checks,
      categories: data.categories,
      verifiedAt: (data.verifiedAt as Timestamp).toDate(),
    } : null);
  }, onError);
}
