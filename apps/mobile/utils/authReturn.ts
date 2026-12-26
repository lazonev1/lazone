import type { Href } from 'expo-router';

type ReturnKind = 'provider' | 'booking' | 'reviews' | 'account' | 'booked' | 'messages';
export type AuthReturn = { returnTo: ReturnKind; returnId?: string };

/** Only known in-app destinations and a single safe public provider ID. */
export function parseAuthReturn(kind: unknown, id: unknown): AuthReturn | undefined {
  if (kind === 'account' || kind === 'booked' || kind === 'messages') return { returnTo: kind };
  if (kind !== 'provider' && kind !== 'booking' && kind !== 'reviews') return undefined;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return undefined;
  return { returnTo: kind, returnId: id };
}

export function authReturnDestination(intent: AuthReturn | undefined, uid?: string): Href {
  switch (intent?.returnTo) {
    case 'provider': return { pathname: '/provider/[id]', params: { id: intent.returnId! } };
    case 'booking':
      return intent.returnId === uid
        ? '/(tabs)'
        : { pathname: '/booking/new', params: { providerId: intent.returnId! } };
    case 'reviews': return { pathname: '/provider/reviews', params: { id: intent.returnId! } };
    case 'account': return '/(tabs)/account';
    case 'booked': return '/(tabs)/booked';
    case 'messages': return '/(tabs)/messages';
    default: return '/(tabs)';
  }
}
