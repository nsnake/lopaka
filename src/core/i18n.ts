import {createI18n} from 'vue-i18n';
import en from './locales/en';
import zh from './locales/zh';

/**
 * Interface language framework.
 *
 * To add a language: drop a pack next to `locales/en.ts` with the same key
 * shape, add its code to `SUPPORTED_LOCALES`, register the pack in
 * `localeMessages` and give it a native name in `AVAILABLE_LOCALES`.
 * Components only reference message keys, so nothing else changes.
 */
export const SUPPORTED_LOCALES = ['en', 'zh'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'lopaka_locale';

/** Selectable languages, labelled by native name (never translated). */
export const AVAILABLE_LOCALES: {code: Locale; label: string}[] = [
    {code: 'en', label: 'English'},
    {code: 'zh', label: '简体中文'},
];

const localeMessages = {en, zh};

/** Map an arbitrary BCP-47-ish tag to a supported locale, if any. */
export function normalizeLocale(value: string | null | undefined): Locale | null {
    if (!value) return null;
    const base = value.trim().toLowerCase().replace('_', '-').split('-')[0];
    return (SUPPORTED_LOCALES as readonly string[]).includes(base) ? (base as Locale) : null;
}

export function resolveLocale(value: string | null | undefined): Locale {
    return normalizeLocale(value) ?? DEFAULT_LOCALE;
}

function readStoredLocale(): string | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(LOCALE_STORAGE_KEY) : null;
    } catch {
        return null;
    }
}

function readNavigatorLanguage(): string | undefined {
    return typeof navigator !== 'undefined' ? navigator.language : undefined;
}

/**
 * Initial locale: saved preference first, then the browser language,
 * then the default. Explicit arguments override the real sources (tests).
 */
export function detectLocale(
    storedValue: string | null = readStoredLocale(),
    navigatorLanguage: string | undefined = readNavigatorLanguage()
): Locale {
    return normalizeLocale(storedValue) ?? normalizeLocale(navigatorLanguage) ?? DEFAULT_LOCALE;
}

export const i18n = createI18n({
    legacy: false,
    locale: detectLocale(),
    fallbackLocale: DEFAULT_LOCALE,
    messages: localeMessages,
});

export function getLocale(): Locale {
    return resolveLocale(i18n.global.locale.value as string);
}

/** Translate a message key; usable from plain TS outside Vue setup. */
export function translate(key: string, params?: Record<string, unknown>): string {
    return params ? i18n.global.t(key, params) : i18n.global.t(key);
}

/** Switch the interface language, persist it, and sync `<html lang>`. */
export function setLocale(value: string): Locale {
    const locale = resolveLocale(value);
    i18n.global.locale.value = locale;
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(LOCALE_STORAGE_KEY, locale);
        }
    } catch {
        // Storage may be unavailable (private mode); the switch still applies.
    }
    if (typeof document !== 'undefined') {
        document.documentElement.lang = locale;
    }
    return locale;
}

// Reflect the initially detected locale on <html lang> without persisting
// it; only an explicit switch via setLocale() writes the preference.
if (typeof document !== 'undefined') {
    document.documentElement.lang = getLocale();
}
