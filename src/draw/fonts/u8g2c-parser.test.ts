import fs from 'fs';
import path from 'path';
import {beforeAll, describe, expect, it} from 'vitest';
import {extractU8G2Symbol, parseCFontBytes, parseU8G2Font} from './u8g2c-parser';
import {encodeBDF} from './bdf-parser';
import {U8G2CFont} from './u8g2c.font';
import {FontFormat} from './font';

function loadFixture(filename: string): string {
    return fs.readFileSync(path.join(__dirname, '__fixtures__', filename), 'utf-8');
}

describe('parseU8G2Font', () => {
    const source = loadFixture('u8g2_font_boutique_bitmap_7x7_t_chinese1.c');

    it('extracts the declared C symbol', () => {
        expect(extractU8G2Symbol(source)).toBe('u8g2_font_boutique_bitmap_7x7_t_chinese1');
        expect(parseU8G2Font(source).symbol).toBe('u8g2_font_boutique_bitmap_7x7_t_chinese1');
    });

    it('reads ascent and descent from the 23-byte header', () => {
        const result = parseU8G2Font(source);
        expect(result.fontAscent).toBe(6);
        expect(result.fontDescent).toBe(1);
        expect(result.pack.meta.size.points).toBe(6);
        expect(result.pack.meta.properties.fontAscent).toBe(6);
        expect(result.pack.meta.properties.fontDescent).toBe(1);
    });

    it('decodes glyphs from the 8-bit section', () => {
        const {pack} = parseU8G2Font(source);
        expect(pack.glyphs.size).toBe(410);

        const a = pack.glyphs.get('A'.codePointAt(0));
        expect(a).toBeDefined();
        expect(a.deviceSize).toEqual([5, 0]);
        // bounds: [xOffset, yOffset adjusted to font points, width, height]
        expect(a.bounds).toEqual([0, 0, 4, 6]);
        expect(a.bytes.length).toBe(6);
    });

    it('decodes glyphs from the Unicode section (Chinese)', () => {
        const {pack} = parseU8G2Font(source);

        const ni = pack.glyphs.get('你'.codePointAt(0));
        expect(ni).toBeDefined();
        expect(ni.char).toBe('你');
        expect(ni.deviceSize).toEqual([8, 0]);
        // 7x7 glyph hanging 1px below the baseline: bounds[1] = -1 + 7 - 6 = 0
        expect(ni.bounds).toEqual([0, 0, 7, 7]);

        expect(pack.glyphs.has('好'.codePointAt(0))).toBe(true);
        expect(pack.glyphs.has('中'.codePointAt(0))).toBe(true);
    });

    it('leaves code points outside the subset undefined', () => {
        const {pack} = parseU8G2Font(source);
        // Not part of this chinese1 subset (verified against the source font).
        expect(pack.glyphs.has('世'.codePointAt(0))).toBe(false);
        expect(pack.glyphs.has('预'.codePointAt(0))).toBe(false);
        expect(pack.glyphs.has('，'.codePointAt(0))).toBe(false);
    });

    it('produces a BDF encoding that round-trips the Chinese glyph', () => {
        const {pack} = parseU8G2Font(source);
        const bdf = encodeBDF(pack);
        expect(bdf).toContain('STARTFONT');
        expect(bdf).toContain('ENCODING 20320'); // 你 U+4F60
        expect(bdf).toContain('BBX 7 7 0 -1');
    });

    it('rejects sources without U8g2 font data', () => {
        expect(() => parseU8G2Font('const int answer = 42;')).toThrow();
        expect(parseCFontBytes('const int answer = 42;').length).toBe(0);
    });
});

describe('U8G2CFont', () => {
    beforeAll(() => {
        if (typeof File !== 'undefined' && !File.prototype.text) {
            File.prototype.text = function () {
                return new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result as string);
                    reader.readAsText(this);
                });
            };
        }
    });

    it('loads from a File, exposes the symbol and reports missing code points', async () => {
        const text = loadFixture('u8g2_font_boutique_bitmap_7x7_t_chinese1.c');
        const file = new File([text], 'u8g2_font_boutique_bitmap_7x7_t_chinese1.c', {type: 'text/plain'});
        const font = new U8G2CFont(file, 'boutique_bitmap_7x7_t_chinese1', null);
        await font.fontReady;

        expect(font.format).toBe(FontFormat.FORMAT_U8G2C);
        expect(font.symbol).toBe('u8g2_font_boutique_bitmap_7x7_t_chinese1');
        expect(font.missingCodePoints('你好')).toEqual([]);
        expect(font.missingCodePoints('你好世界')).toEqual(['世'.codePointAt(0), '界'.codePointAt(0)]);
        // Two 8px-wide Chinese glyphs.
        expect(font.getSize(null, '你好').x).toBe(16);
    });
});
