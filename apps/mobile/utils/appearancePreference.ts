import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';

export type AppearancePreference = 'light' | 'dark' | 'system';
const KEY = 'userAppearance';
let current: AppearancePreference = 'system';
const listeners = new Set<() => void>();

export function normalizeAppearance(value: unknown): AppearancePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

function applyAppearance(value: AppearancePreference) {
  Appearance.setColorScheme(value === 'system' ? 'unspecified' : value);
  current = value;
  listeners.forEach(listener => listener());
}

export function getAppearancePreference() {
  return current;
}

export function subscribeAppearance(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function initializeAppearance() {
  let value: AppearancePreference = 'system';
  try {
    value = normalizeAppearance(await AsyncStorage.getItem(KEY));
  } catch {
    // A failed local preference read must not prevent app startup.
  }
  applyAppearance(value);
}

export async function saveAppearance(value: AppearancePreference) {
  await AsyncStorage.setItem(KEY, value);
  applyAppearance(value);
}
