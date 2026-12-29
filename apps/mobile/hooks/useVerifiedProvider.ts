import { useEffect, useState } from 'react';
import {
  subscribeToVerifiedProvider,
  type VerifiedProvider,
} from '@/backend/main/src/services/verifiedProviderService';

/**
 * A provider's badge, live: approval and revocation show without a refresh.
 * Null while loading, when not verified, and when it can't be read, so the app
 * never shows a badge it isn't sure of.
 */
export function useVerifiedProvider(providerId?: string): VerifiedProvider | null {
  const [state, setState] = useState<{ providerId: string; badge: VerifiedProvider | null } | null>(null);

  useEffect(() => {
    if (!providerId) return;
    return subscribeToVerifiedProvider(
      providerId,
      (badge) => setState({ providerId, badge }),
      (error) => {
        console.warn('Unable to read the verification badge:', error.message);
        setState(null);
      },
    );
  }, [providerId]);

  // A recycled list row must not show the previous provider's badge.
  return state && state.providerId === providerId ? state.badge : null;
}
