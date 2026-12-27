import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getLocales } from 'expo-localization';
import { I18nManager } from 'react-native';

import en from '../i18n/en.json';
import fa from '../i18n/fa.json';
import { SOUND_KEYS, SoundKey } from './labels';
import type { Language } from './settings';

export type Lang = 'en' | 'fa';

export function resolveLanguage(pref: Language): Lang {
  if (pref !== 'system') return pref;
  return getLocales()[0]?.languageCode === 'fa' ? 'fa' : 'en';
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fa: { translation: fa } },
  lng: resolveLanguage('system'),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

/**
 * Switches the UI language. Returns true when the layout direction changed,
 * which only takes effect after the app restarts.
 */
export function applyLanguage(pref: Language): boolean {
  const lang = resolveLanguage(pref);
  if (i18n.language !== lang) i18n.changeLanguage(lang);
  const rtl = lang === 'fa';
  if (I18nManager.isRTL !== rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    return true;
  }
  return false;
}

export function currentLang(): Lang {
  return i18n.language === 'fa' ? 'fa' : 'en';
}

/** Localized strings handed to native code for notifications. */
export function nativeStrings(): Record<string, string> {
  return i18n.t('native', { returnObjects: true }) as Record<string, string>;
}

/** Sound names as they read inside the native alarm/summary sentences. */
export function nativeSoundNames(): Record<SoundKey, string> {
  const base = currentLang() === 'fa' ? 'sounds' : 'soundsLower';
  return Object.fromEntries(SOUND_KEYS.map((k) => [k, i18n.t(`${base}.${k}`)])) as Record<SoundKey, string>;
}

export function speechLang(): string {
  return currentLang() === 'fa' ? 'fa-IR' : 'en-US';
}

export default i18n;
