import { useEffect, useState } from 'react';
import { getPublicProfile } from '@/backend/main/src/services/publicProfileService';

const FRESH_MS = 60_000;
const cache = new Map<string, { avatar?: string; readAt: number }>();

/**
 * A person's photo as it is now. A chat keeps the photo from the day it began,
 * and that file is gone once the person changes it, so chats read it again.
 */
export function useCurrentPhoto(userId?: string, saved?: string): string | undefined {
  const [current, setCurrent] = useState<{ userId: string; avatar?: string } | null>(null);

  useEffect(() => {
    if (!userId) return;
    const known = cache.get(userId);
    if (known && Date.now() - known.readAt < FRESH_MS) {
      setCurrent({ userId, avatar: known.avatar });
      return;
    }
    let active = true;
    getPublicProfile(userId)
      .then((profile) => {
        cache.set(userId, { avatar: profile?.avatar, readAt: Date.now() });
        if (active) setCurrent({ userId, avatar: profile?.avatar });
      })
      .catch(() => { /* Keep showing the saved photo. */ });
    return () => { active = false; };
  }, [userId]);

  return current && current.userId === userId ? current.avatar : saved;
}
