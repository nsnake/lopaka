import {describe, expect, it} from 'vitest';
import {bdfFonts, u8g2cFonts, u8g2FontBase} from './fontTypes';
import {FontFormat} from './font';
import {U8g2Platform} from '../../platforms/u8g2';
import {TextLayer} from '../../core/layers/text.layer';
import {Point} from '../../core/point';

describe('U8g2 .c Chinese font catalog', () => {
    it('contains the 60 Chinese/GB font variants with unique names and symbols', () => {
        expect(u8g2cFonts).toHaveLength(60);
        expect(new Set(u8g2cFonts.map((f) => f.name)).size).toBe(60);
        expect(new Set(u8g2cFonts.map((f) => f.symbol)).size).toBe(60);
    });

    it('derives name, symbol and file URL consistently for every entry', () => {
        expect(u8g2FontBase.length).toBeGreaterThan(0);
        for (const font of u8g2cFonts) {
            expect(font.format).toBe(FontFormat.FORMAT_U8G2C);
            expect(font.symbol).toMatch(/^u8g2_font_/);
            expect(font.name).toBe(font.symbol.replace(/^u8g2_font_/, ''));
            expect(font.title).toBe(font.name);
            expect(font.file).toBe(`${u8g2FontBase}/${font.symbol}.c`);
        }
    });

    it('includes representative full and subset fonts', () => {
        const symbols = u8g2cFonts.map((f) => f.symbol);
        expect(symbols).toContain('u8g2_font_wqy12_t_gb2312');
        expect(symbols).toContain('u8g2_font_boutique_bitmap_7x7_t_chinese1');
        expect(symbols).toContain('u8g2_font_gb16st_t_1');
        expect(symbols).toContain('u8g2_font_gb24st_t_3');
    });

    it('is appended to the U8g2 platform fonts after the built-in BDF fonts', () => {
        const platform = new U8g2Platform();
        const fonts = platform.getFonts();
        expect(fonts).toHaveLength(bdfFonts.length + u8g2cFonts.length);
        expect(fonts[0].name).toBe(bdfFonts[0].name);
        expect(fonts.find((f) => f.name === 'wqy12_t_gb2312')?.symbol).toBe('u8g2_font_wqy12_t_gb2312');
    });

    it('generates the catalog symbol even before the font instance carries it', () => {
        const platform = new U8g2Platform();
        platform.setTemplate('arduino');
        const layer = new TextLayer(platform.features);
        // Font stub without a loaded symbol: generation must fall back to the
        // catalog entry's symbol instead of appending _tr.
        layer.font = {
            name: 'wqy12_t_gb2312',
            title: 'wqy12_t_gb2312',
            format: FontFormat.FORMAT_U8G2C,
        } as any;
        layer.text = '温度';
        layer.position = new Point(3, 11);
        layer.name = 'str_temperature';
        layer.index = 0;
        (layer as any).uid = 'catalogfont1';

        const source = platform.sourceMapParser.parse(platform.generateSourceCode([layer])).code;

        expect(source).toContain('u8g2.setFont(u8g2_font_wqy12_t_gb2312);');
        expect(source).not.toContain('gb2312_tr');
        expect(source).toContain('u8g2.drawUTF8(3, 11, "温度");');
    });
});
