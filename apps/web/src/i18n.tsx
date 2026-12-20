import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { auth } from './firebase';
import en from './locales/en.json';
import fr from './locales/fr.json';

// French first, English second (docs/provider-verification.md).
export type Language = 'fr' | 'en';
const resources = { fr, en } as const;
const STORAGE_KEY = 'lazone.language';

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];
export type MessageKey = Leaves<typeof fr>;

function initialLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'fr' || stored === 'en') return stored;
  return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

function lookup(language: Language, key: MessageKey): string {
  let value: unknown = resources[language];
  for (const part of key.split('.')) value = (value as Record<string, unknown>)[part];
  return typeof value === 'string' ? value : key;
}

type Translate = (key: MessageKey, values?: Record<string, string>) => string;
const I18nContext = createContext<{ language: Language; setLanguage: (language: Language) => void; t: Translate } | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    auth.languageCode = language; // language of the SMS Firebase sends
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    localStorage.setItem(STORAGE_KEY, next);
    setLanguageState(next);
  }, []);

  const t = useCallback<Translate>(
    (key, values) => lookup(language, key).replace(/{{\s*(\w+)\s*}}/g, (_, name: string) => values?.[name] ?? ''),
    [language],
  );

  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}
