import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
    AVAILABLE_LOCALES,
    DEFAULT_LOCALE,
    LOCALE_STORAGE_KEY,
    SUPPORTED_LOCALES,
    detectLocale,
    getLocale,
    normalizeLocale,
    resolveLocale,
    setLocale,
    translate,
} from './i18n';
import en from './locales/en';
import zh from './locales/zh';
import {ButtonTool} from '../editor/tools/button.tool';
import {RectTool} from '../editor/tools/rect.tool';

function leafKeys(node: unknown, prefix = ''): string[] {
    if (node === null || typeof node !== 'object') return [prefix];
    return Object.entries(node).flatMap(([key, value]) => leafKeys(value, prefix ? `${prefix}.${key}` : key));
}

describe('normalizeLocale', () => {
    it('accepts supported exact codes', () => {
        expect(normalizeLocale('en')).toBe('en');
        expect(normalizeLocale('zh')).toBe('zh');
    });

    it('maps regional tags to their supported base language', () => {
        expect(normalizeLocale('zh-CN')).toBe('zh');
        expect(normalizeLocale('ZH_tw')).toBe('zh');
        expect(normalizeLocale('en-US')).toBe('en');
    });

    it('rejects unsupported or empty values', () => {
        expect(normalizeLocale('fr')).toBeNull();
        expect(normalizeLocale('')).toBeNull();
        expect(normalizeLocale(null)).toBeNull();
        expect(normalizeLocale(undefined)).toBeNull();
    });
});

describe('resolveLocale', () => {
    it('falls back to the default locale for unsupported values', () => {
        expect(resolveLocale('fr-FR')).toBe(DEFAULT_LOCALE);
        expect(resolveLocale(null)).toBe(DEFAULT_LOCALE);
    });
});

describe('detectLocale', () => {
    it('prefers a supported saved preference over the browser language', () => {
        expect(detectLocale('zh', 'en-US')).toBe('zh');
        expect(detectLocale('en', 'zh-CN')).toBe('en');
    });

    it('falls through an unsupported saved preference to the browser language', () => {
        expect(detectLocale('fr', 'zh-CN')).toBe('zh');
    });

    it('uses the browser language when nothing is saved', () => {
        expect(detectLocale(null, 'zh-Hans-CN')).toBe('zh');
        expect(detectLocale(null, 'en-GB')).toBe('en');
    });

    it('falls back to the default when neither source is supported', () => {
        expect(detectLocale(null, 'fr-FR')).toBe(DEFAULT_LOCALE);
        expect(detectLocale(null, undefined)).toBe(DEFAULT_LOCALE);
    });
});

describe('locale packs', () => {
    it('offer exactly the supported locales in the switcher', () => {
        expect(AVAILABLE_LOCALES.map((available) => available.code)).toEqual([...SUPPORTED_LOCALES]);
    });

    it('keep every locale pack keyed identically to the English reference', () => {
        expect(leafKeys(zh).sort()).toEqual(leafKeys(en).sort());
    });
});

describe('setLocale', () => {
    beforeEach(() => {
        localStorage.removeItem(LOCALE_STORAGE_KEY);
        setLocale(DEFAULT_LOCALE);
    });

    afterEach(() => {
        localStorage.removeItem(LOCALE_STORAGE_KEY);
        setLocale(DEFAULT_LOCALE);
    });

    it('switches the active locale and persists the choice', () => {
        expect(setLocale('zh-CN')).toBe('zh');
        expect(getLocale()).toBe('zh');
        expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh');
        expect(translate('common.cancel')).toBe('取消');
    });

    it('resolves unsupported targets to the default locale', () => {
        setLocale('zh');
        expect(setLocale('fr')).toBe(DEFAULT_LOCALE);
        expect(translate('common.cancel')).toBe('Cancel');
    });

    it('supports interpolation in translated messages', () => {
        expect(translate('inspector.selectedLayers', {count: 3})).toBe('Selected layers (3)');
        setLocale('zh');
        expect(translate('inspector.selectedLayers', {count: 3})).toBe('已选图层（3）');
    });

    it('translates tool titles outside Vue setup', () => {
        const buttonTool = new ButtonTool({} as never);
        const rectTool = new RectTool({} as never);
        expect(buttonTool.getTitle()).toBe('Button');
        expect(rectTool.getTitle()).toBe('Rectangle');

        setLocale('zh');
        expect(buttonTool.getTitle()).toBe('按钮');
        expect(rectTool.getTitle()).toBe('矩形');
    });
});
