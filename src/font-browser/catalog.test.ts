import {describe, expect, it} from 'vitest';
import {
    applyHeights,
    buildRangesFromCodePoints,
    charsetKey,
    cpToHex,
    cycleTriState,
    decodeTriFilter,
    encodeTriFilter,
    filterCatalogFonts,
    fontHasAllCodePoints,
    getUnicodeBlock,
    groupCodePointsByBlock,
    hasCodePointInRanges,
    heightBounds,
    parseFontListMarkdown,
    parseFontName,
    previewStats,
    wikiUrlForFont,
} from './catalog';

describe('parseFontName', () => {
    it('parses a normal transparent suffix', () => {
        const f = parseFontName('u8g2_font_6x10_tr');
        expect(f).toMatchObject({stripped: '6x10_tr', baseName: '6x10', mode: 't', charset: 'r'});
        expect(f!.charsetKey).toBe('r');
    });

    it('parses the extended suffix used by Chinese fonts', () => {
        const f = parseFontName('u8g2_font_wqy12_t_gb2312');
        expect(f).toMatchObject({baseName: 'wqy12', mode: 't', charset: 'gb2312'});
        expect(f!.charsetKey).toBe('zh');
        expect(f!.family).toBe('wqy');
    });

    it('classifies gb16st/gb24st numbered variants as Chinese', () => {
        const f = parseFontName('u8g2_font_gb16st_t_1');
        expect(f).toMatchObject({mode: 't', charset: '1'});
        expect(f!.charsetKey).toBe('zh');
    });

    it('keeps t_all in the full class', () => {
        const f = parseFontName('u8g2_font_boutique_bitmap_9x9_t_all');
        expect(f!.charsetKey).toBe('f');
    });

    it('keeps WxH dimensions in the family name', () => {
        const f = parseFontName('u8g2_font_boutique_bitmap_7x7_t_chinese1');
        expect(f!.family).toBe('boutique_bitmap_7x7');
        expect(f!.charsetKey).toBe('zh');
    });

    it('rejects names with fewer than two parts', () => {
        expect(parseFontName('u8g2_font_foo')).toBeNull();
    });
});

describe('charsetKey', () => {
    it('maps script charsets and icon families', () => {
        expect(charsetKey('cyrillic', '6x10')).toBe('c');
        expect(charsetKey('japanese1', '6x10')).toBe('j');
        expect(charsetKey('korean1', '6x10')).toBe('k');
        expect(charsetKey('s', 'm2icon')).toBe('i');
        expect(charsetKey('s', '6x10')).toBe('s');
        expect(charsetKey('chinese2', 'wqy12')).toBe('zh');
    });
});

describe('parseFontListMarkdown', () => {
    const md = [
        '- [u8g2_font_6x10_tr](https://github.com/olikraus/u8g2/wiki/fntgrpunifont#6x10) unifont',
        'plain line u8g2_font_wqy12_t_gb2312 wqy (fntgrpchinese)',
        'duplicate u8g2_font_6x10_tr again',
    ].join('\n');

    it('collects unique fonts with wiki and group links', () => {
        const fonts = parseFontListMarkdown(md);
        expect(fonts.map((f) => f.name)).toEqual(['u8g2_font_6x10_tr', 'u8g2_font_wqy12_t_gb2312']);
        expect(fonts[0].wikiUrl).toContain('fntgrpunifont');
        expect(fonts[1].groupSlug).toBe('chinese');
        expect(wikiUrlForFont(fonts[1])).toContain('fntgrpchinese');
    });
});

describe('tri-state filters', () => {
    it('cycles any -> include -> exclude -> any', () => {
        expect(cycleTriState('any')).toBe('include');
        expect(cycleTriState('include')).toBe('exclude');
        expect(cycleTriState('exclude')).toBe('any');
    });

    it('round-trips through URL encoding and drops unknown values', () => {
        const encoded = encodeTriFilter({t: 'include', zh: 'exclude', r: 'any'});
        expect(encoded).toBe('t=include,zh=exclude');
        expect(decodeTriFilter(encoded, ['t', 'zh'])).toEqual({t: 'include', zh: 'exclude'});
        expect(decodeTriFilter('x=include,t=bogus', ['t'])).toEqual({});
    });
});

describe('coverage ranges', () => {
    const ranges = buildRangesFromCodePoints([65, 66, 67, 69, 97, 66]);

    it('builds sorted unique ranges', () => {
        expect(ranges).toEqual([
            [65, 67],
            [69, 69],
            [97, 97],
        ]);
    });

    it('looks up code points by binary search', () => {
        expect(hasCodePointInRanges(ranges, 66)).toBe(true);
        expect(hasCodePointInRanges(ranges, 68)).toBe(false);
        expect(hasCodePointInRanges(undefined, 65)).toBe(false);
    });

    it('requires every code point and never passes unknown coverage', () => {
        expect(fontHasAllCodePoints(ranges, [65, 97])).toBe(true);
        expect(fontHasAllCodePoints(ranges, [65, 98])).toBe(false);
        expect(fontHasAllCodePoints(undefined, [65])).toBe(false);
        expect(fontHasAllCodePoints(undefined, [])).toBe(true);
    });
});

describe('filterCatalogFonts', () => {
    const raw = [
        parseFontName('u8g2_font_6x10_tr')!,
        parseFontName('u8g2_font_wqy12_t_gb2312')!,
        parseFontName('u8g2_font_wqy16_t_chinese1')!,
        parseFontName('u8g2_font_10x20_hr')!,
    ];
    const fonts = applyHeights(raw, {
        u8g2_font_6x10_tr: 10,
        u8g2_font_wqy12_t_gb2312: 14,
        u8g2_font_wqy16_t_chinese1: 14,
        // 10x20_hr deliberately left with unknown height
    });
    const ranges = new Map([
        ['u8g2_font_wqy12_t_gb2312', buildRangesFromCodePoints([0x4e2d, 0x6587])],
        ['u8g2_font_wqy16_t_chinese1', buildRangesFromCodePoints([0x4e2d])],
    ]);

    it('finds height bounds from known entries', () => {
        expect(heightBounds(fonts)).toEqual({min: 10, max: 14});
    });

    it('filters by name fragment', () => {
        expect(filterCatalogFonts(fonts, {query: 'wqY'}).map((f) => f.name)).toEqual([
            'u8g2_font_wqy12_t_gb2312',
            'u8g2_font_wqy16_t_chinese1',
        ]);
    });

    it('hides unknown heights only when the range is narrowed', () => {
        expect(filterCatalogFonts(fonts, {minHeight: 10, maxHeight: 14})).toHaveLength(4);
        expect(filterCatalogFonts(fonts, {minHeight: 11, maxHeight: 14}).map((f) => f.name)).not.toContain(
            'u8g2_font_10x20_hr'
        );
    });

    it('applies include/exclude tri-states for mode and charset', () => {
        expect(filterCatalogFonts(fonts, {charsetFilter: {zh: 'include'}})).toHaveLength(2);
        expect(filterCatalogFonts(fonts, {charsetFilter: {zh: 'exclude'}})).toHaveLength(2);
        expect(filterCatalogFonts(fonts, {modeFilter: {h: 'include'}}).map((f) => f.name)).toEqual([
            'u8g2_font_10x20_hr',
        ]);
    });

    it('requires all searched characters to be covered', () => {
        expect(filterCatalogFonts(fonts, {charText: '中文', glyphRanges: ranges}).map((f) => f.name)).toEqual([
            'u8g2_font_wqy12_t_gb2312',
        ]);
        // Without an index nothing satisfies a character search.
        expect(filterCatalogFonts(fonts, {charText: '中'})).toEqual([]);
    });
});

describe('unicode block grouping', () => {
    it('names the main blocks bilingually', () => {
        expect(getUnicodeBlock(0x41).zh).toBe('基本拉丁');
        expect(getUnicodeBlock(0x4e2d).en).toBe('CJK Unified Ideographs');
        expect(getUnicodeBlock(0x1f600).id).toBe('other');
    });

    it('groups code points in encounter order', () => {
        const groups = groupCodePointsByBlock([0x41, 0x4e2d, 0x42, 0x4e2e]);
        expect(groups.map((g) => g.block.id)).toEqual(['basic-latin', 'cjk']);
        expect(groups[1].codePoints).toEqual([0x4e2d, 0x4e2e]);
    });
});

describe('previewStats', () => {
    it('counts rendered occurrences and de-duplicates missing code points', () => {
        const glyphs = new Set([0x4e2d, 0x6587]);
        const stats = previewStats('中文世世世', glyphs);
        expect(stats.total).toBe(5);
        expect(stats.rendered).toBe(2);
        expect(stats.missingCodePoints).toEqual([0x4e16]);
        expect(stats.missingChars).toEqual(['世']);
        expect(cpToHex(0x4e16)).toBe('U+4E16');
    });
});
