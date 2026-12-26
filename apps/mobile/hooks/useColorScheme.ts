import { useColorScheme as useNativeColorScheme } from 'react-native';
import { useSyncExternalStore } from 'react';
import { getAppearancePreference, subscribeAppearance } from '@/utils/appearancePreference';

/**
 * Normalize React Native's platform-specific `unspecified` value so the rest
 * of the application has one stable light/dark theme contract.
 */
export function useColorScheme(): 'light' | 'dark' | null {
  const colorScheme = useNativeColorScheme();
  const preference = useSyncExternalStore(subscribeAppearance, getAppearancePreference, () => 'system' as const);

  if (preference !== 'system') return preference;
  return colorScheme === 'light' || colorScheme === 'dark' ? colorScheme : null;
}
