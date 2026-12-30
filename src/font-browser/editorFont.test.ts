import {describe, expect, it} from 'vitest';
import {FontFormat} from '../draw/fonts/font';
import {buildEditorFontEntry, isValidFontSymbol} from './editorFont';

describe('font symbol validation', () => {
    it('accepts well-formed U8g2 font symbols', () => {
        expect(isValidFontSymbol('u8g2_font_wqy12_t_gb2312')).toBe(true);
        expect(isValidFontSymbol('u8g2_font_6x10_tr')).toBe(true);
    });

    it('rejects anything else', () => {
        expect(isValidFontSymbol('wqy12')).toBe(false);
        expect(isValidFontSymbol('u8g2_font_')).toBe(false);
        expect(isValidFontSymbol('../u8g2_font_x')).toBe(false);
        expect(isValidFontSymbol('u8g2_font_x.c')).toBe(false);
        expect(isValidFontSymbol(undefined)).toBe(false);
        expect(isValidFontSymbol(['u8g2_font_6x10_tr'])).toBe(false);
    });
});

describe('buildEditorFontEntry', () => {
    it('derives name, symbol and file URL from the base', () => {
        const entry = buildEditorFontEntry('u8g2_font_wqy12_t_gb2312', 'https://cdn.example/fonts/');
        expect(entry.name).toBe('wqy12_t_gb2312');
        expect(entry.title).toBe('wqy12_t_gb2312');
        expect(entry.symbol).toBe('u8g2_font_wqy12_t_gb2312');
        expect(entry.file).toBe('https://cdn.example/fonts/u8g2_font_wqy12_t_gb2312.c');
        expect(entry.format).toBe(FontFormat.FORMAT_U8G2C);
    });
});
