import { useEffect, useState, useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';
import { getAppearancePreference, subscribeAppearance } from '@/utils/appearancePreference';

/**
 * To support static rendering, this value needs to be re-calculated on the client side for web
 */
export function useColorScheme() {
  const [hasHydrated, setHasHydrated] = useState(false);

  useEffect(() => {
    setHasHydrated(true);
  }, []);

  const colorScheme = useRNColorScheme();
  const preference = useSyncExternalStore(subscribeAppearance, getAppearancePreference, () => 'system' as const);

  if (hasHydrated) {
    return preference !== 'system' ? preference : (colorScheme === 'dark' ? 'dark' : 'light');
  }

  return 'light';
}
