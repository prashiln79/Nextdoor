import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { SupportedLanguage } from '@goa-connect/shared';
import en from './locales/en.json';

const resources = {
  en: { translation: en },
  // Localization-ready namespaces for Konkani, Marathi, and Hindi (fall back cleanly to English)
  kok: { translation: en },
  mr: { translation: en },
  hi: { translation: en },
} as const;

export function detectInitialLanguage(): SupportedLanguage {
  try {
    const locales = getLocales();
    const code = locales[0]?.languageCode;
    if (code === 'kok' || code === 'mr' || code === 'hi' || code === 'en') {
      return code;
    }
  } catch {
    // Non-Expo test environment fallback
  }
  return 'en';
}

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources,
    lng: 'en',
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  });
}

export default i18n;
