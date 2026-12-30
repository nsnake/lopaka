/**
 * Pure logic for the U8g2 font catalog: font-name decomposition, the
 * upstream Wiki list parsing, tri-state filtering, glyph coverage ranges,
 * Unicode block grouping and preview statistics.
 *
 * Behaviour is reimplemented from the U8g2 font naming scheme and the
 * upstream list format (not copied from any existing tool), with two
 * deliberate improvements: Chinese/GB fonts form their own charset class
 * instead of falling into the generic symbol class, and fonts whose
 * coverage is unknown never satisfy a character search.
 */

export const WIKI_BASE = 'https://github.com/olikraus/u8g2/wiki/fntgrp';
export const FONT_LIST_URLS = [
    'https://raw.githubusercontent.com/wiki/olikraus/u8g2/fntlistall.md',
    'https://raw.githubusercontent.com/wiki/olikraus/u8g2/fntlistallplain.md',
];
/** Click-through target for a font's .c source on GitHub. */
export const FONT_SOURCE_BASE =
    'https://github.com/olikraus/u8g2/blob/master/tools/font/build/single_font_files';

export type CharsetKey = 'r' | 'f' | 'n' | 'u' | 'e' | 's' | 'c' | 'i' | 'j' | 'k' | 'zh';

export interface U8G2CatalogFont {
    /** Full symbol, e.g. u8g2_font_wqy12_t_gb2312. */
    name: string;
    /** Symbol without the u8g2_font_ prefix. */
    stripped: string;
    baseName: string;
    family: string;
    /** Single-char mode code: t (transparent), h (equal height), m (monospace), 8 (8x8 tile). */
    mode: string;
    /** Raw charset suffix after the mode code (may be ''). */
    charset: string;
    charsetKey: CharsetKey;
    /** Pixel height (ascent + descent); 0 means unknown. */
    height: number;
    heightVerified: boolean;
    wikiUrl: string | null;
    wikiGroupUrl: string | null;
    groupSlug: string | null;
    glyphCount?: number;
}

const VALID_MODES = new Set(['t', 'h', 'm', '8']);

/**
 * Map the raw charset suffix (plus the base name, needed to recognise icon
 * families and the gb16st/gb24st Chinese fonts whose suffix is just 1/2/3)
 * onto a filter class. Chinese/GB charsets get their own 'zh' class.
 */
export function charsetKey(cs: string, baseName: string): CharsetKey {
    const base = baseName ?? '';
    if (
        cs.includes('chinese') ||
        cs.includes('gb2312') ||
        base.includes('gb16st') ||
        base.includes('gb24st')
    ) {
        return 'zh';
    }
    const isIcon = cs.includes('icon') || base.includes('icon') || base.includes('iconic');
    if (!cs || cs === 's') {
        return isIcon ? 'i' : 's';
    }
    if (cs === 'r') return 'r';
    if (cs === 'f' || cs === 'all') return 'f';
    if (cs === 'n') return 'n';
    if (cs === 'u') return 'u';
    if (cs === 'e') return 'e';
    if (cs.includes('japanese')) return 'j';
    if (cs.includes('korean')) return 'k';
    if (cs.includes('cyr') || cs.includes('hebrew') || cs.includes('arabic') || cs.includes('greek')) {
        return 'c';
    }
    if (isIcon) return 'i';
    return 's';
}

/** Decompose a full U8g2 font symbol into catalog metadata. */
export function parseFontName(
    name: string,
    wikiUrl: string | null = null,
    groupSlug: string | null = null
): U8G2CatalogFont | null {
    const stripped = name.replace(/^u8g2_font_/, '');
    const parts = stripped.split('_');
    if (parts.length < 2) return null;

    const last = parts[parts.length - 1];
    const prevLast = parts[parts.length - 2] ?? '';

    let mode: string;
    let charset: string;
    let baseParts: string[];
    if (VALID_MODES.has(last[0])) {
        // Normal suffix: "tr", "tf", "hn", "mr", single "t"/"8", ...
        mode = last[0];
        charset = last.slice(1);
        baseParts = parts.slice(0, -1);
    } else if (prevLast.length === 1 && VALID_MODES.has(prevLast)) {
        // Extended suffix: mode token followed by a long charset name,
        // e.g. "_t_gb2312", "_t_chinese1", "_t_all", "_t_1".
        mode = prevLast;
        charset = last;
        baseParts = parts.slice(0, -2);
    } else {
        mode = last[0];
        charset = last.slice(1);
        baseParts = parts.slice(0, -1);
    }

    const baseName = baseParts.join('_');
    if (!baseName) return null;

    // Family: strip a trailing digit run (the design size), but keep a
    // trailing WxH dimension such as "5x7" or "7x7" intact.
    const hm = baseName.match(/(\d+)$/);
    const family = (hm && !/\d+x\d+$/.test(baseName) ? baseName.slice(0, -hm[0].length) : baseName).replace(
        /_+$/,
        ''
    );

    return {
        name,
        stripped,
        baseName,
        family,
        mode,
        charset,
        charsetKey: charsetKey(charset, baseName),
        height: 0,
        heightVerified: false,
        wikiUrl: wikiUrl ?? null,
        wikiGroupUrl: wikiUrl ? wikiUrl.split('#')[0] : null,
        groupSlug,
        glyphCount: undefined,
    };
}

export function normalizeWikiUrl(href: string): string | null {
    const h = href.trim();
    if (!h) return null;
    if (/^https?:\/\//i.test(h)) return h;
    if (h.startsWith('/')) return `https://github.com${h}`;
    const clean = h.replace(/^\.\//, '').replace(/^wiki\//, '');
    if (clean.startsWith('fntgrp') || clean.startsWith('fntlist')) {
        return `https://github.com/olikraus/u8g2/wiki/${clean}`;
    }
    return null;
}

export function normalizeGroupSlug(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const grp = raw.toLowerCase().match(/fntgrp([a-z0-9_]+)/);
    if (grp) return grp[1] || null;
    const clean = raw
        .toLowerCase()
        .replace(/\[[^\]]+\]\([^)]+\)/g, ' ')
        .replace(/[^a-z0-9]+/g, '')
        .replace(/^fntgrp/, '');
    return clean || null;
}

export function groupWikiUrlForFont(font: U8G2CatalogFont): string {
    if (font.wikiGroupUrl) return font.wikiGroupUrl;
    if (font.groupSlug) {
        const slug = normalizeGroupSlug(font.groupSlug);
        if (slug) return WIKI_BASE + slug;
    }
    return WIKI_BASE + font.baseName.toLowerCase();
}

export function wikiUrlForFont(font: U8G2CatalogFont): string {
    if (font.wikiUrl) return font.wikiUrl;
    return `${groupWikiUrlForFont(font)}#${font.baseName.toLowerCase()}`;
}

export function fontSourceUrl(symbol: string): string {
    return `${FONT_SOURCE_BASE}/${symbol}.c`;
}

/**
 * Parse the upstream `fntlistall` Wiki markdown (or its plain variant):
 * collect every unique `u8g2_font_*` symbol with the wiki link and group
 * slug declared on its line.
 */
export function parseFontListMarkdown(text: string): U8G2CatalogFont[] {
    const seen = new Set<string>();
    const wikiByName = new Map<string, string>();
    const groupByName = new Map<string, string>();
    const parsed: U8G2CatalogFont[] = [];

    for (const line of text.split('\n')) {
        const linkRe = /\[(u8g2_font_\w+)\]\(([^)]+)\)/g;
        let lm: RegExpExecArray | null;
        while ((lm = linkRe.exec(line)) !== null) {
            const url = normalizeWikiUrl(lm[2]);
            if (url) wikiByName.set(lm[1], url);
        }

        const famLine = line.match(/\b(u8g2_font_\w+)\b\s+(.+?)\s*$/);
        if (famLine) {
            const gFromLink = line.match(/\((fntgrp[^)\s#]+)(?:#[^)]+)?\)/i);
            const slug = (gFromLink && normalizeGroupSlug(gFromLink[1])) || normalizeGroupSlug(famLine[2]);
            if (slug) groupByName.set(famLine[1], slug);
        }

        const matches = line.match(/\bu8g2_font_\w+\b/g);
        if (!matches) continue;
        for (const name of matches) {
            if (seen.has(name)) continue;
            seen.add(name);
            const font = parseFontName(name, wikiByName.get(name) ?? null, groupByName.get(name) ?? null);
            if (font) parsed.push(font);
        }
    }
    return parsed;
}

// ── Code points and coverage ranges ──────────────────────────────────────────

export function toCodePoints(text: string): number[] {
    const out: number[] = [];
    for (const ch of text ?? '') {
        const cp = ch.codePointAt(0);
        if (cp !== undefined) out.push(cp);
    }
    return out;
}

export function uniqueCodePoints(text: string): number[] {
    return [...new Set(toCodePoints(text))];
}

export function cpToHex(cp: number): string {
    return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
}

export function cpToChar(cp: number): string {
    try {
        return String.fromCodePoint(cp);
    } catch {
        return '';
    }
}

export type CodePointRange = [number, number];

export function buildRangesFromCodePoints(codePoints: Iterable<number>): CodePointRange[] {
    const sorted = [...new Set(codePoints)].sort((a, b) => a - b);
    if (sorted.length === 0) return [];
    const ranges: CodePointRange[] = [];
    let start = sorted[0];
    let end = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
        const cp = sorted[i];
        if (cp === end + 1) {
            end = cp;
        } else {
            ranges.push([start, end]);
            start = cp;
            end = cp;
        }
    }
    ranges.push([start, end]);
    return ranges;
}

export function buildRangesFromGlyphs(glyphs: ReadonlyMap<number, unknown>): CodePointRange[] {
    return buildRangesFromCodePoints(glyphs.keys());
}

export function hasCodePointInRanges(ranges: CodePointRange[] | undefined, cp: number): boolean {
    if (!ranges || ranges.length === 0) return false;
    let lo = 0;
    let hi = ranges.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const [a, b] = ranges[mid];
        if (cp < a) hi = mid - 1;
        else if (cp > b) lo = mid + 1;
        else return true;
    }
    return false;
}

/**
 * True when the font's indexed coverage contains every requested code
 * point. Unknown coverage (no ranges) never satisfies a search.
 */
export function fontHasAllCodePoints(
    ranges: CodePointRange[] | undefined,
    codePoints: number[]
): boolean {
    if (codePoints.length === 0) return true;
    if (!ranges) return false;
    return codePoints.every((cp) => hasCodePointInRanges(ranges, cp));
}

// ── Tri-state filters ────────────────────────────────────────────────────────

export type TriState = 'any' | 'include' | 'exclude';
export type TriFilter = Record<string, TriState>;

export function cycleTriState(state: TriState): TriState {
    return state === 'any' ? 'include' : state === 'include' ? 'exclude' : 'any';
}

function matchesTriState(value: string, filter: TriFilter): boolean {
    const included = Object.keys(filter).filter((k) => filter[k] === 'include');
    if (filter[value] === 'exclude') return false;
    if (included.length > 0 && !included.includes(value)) return false;
    return true;
}

/** Encode a tri-state map as `key=include,key2=exclude` for URL queries. */
export function encodeTriFilter(filter: TriFilter): string {
    return Object.entries(filter)
        .filter(([, v]) => v !== 'any')
        .map(([k, v]) => `${k}=${v}`)
        .join(',');
}

/** Inverse of {@link encodeTriFilter}; unknown keys/states are dropped. */
export function decodeTriFilter(value: string | undefined, allowed: string[]): TriFilter {
    const out: TriFilter = {};
    if (!value) return out;
    for (const part of value.split(',')) {
        const [key, state] = part.split('=');
        if (allowed.includes(key) && (state === 'include' || state === 'exclude')) {
            out[key] = state;
        }
    }
    return out;
}

// ── Height handling ──────────────────────────────────────────────────────────

export function heightBounds(fonts: U8G2CatalogFont[]): { min: number; max: number } | null {
    let min = Infinity;
    let max = -Infinity;
    for (const f of fonts) {
        if (f.height > 0) {
            min = Math.min(min, f.height);
            max = Math.max(max, f.height);
        }
    }
    return Number.isFinite(min) ? { min, max } : null;
}

/** Return a copy of the catalog with verified heights applied where known. */
export function applyHeights(
    fonts: U8G2CatalogFont[],
    heights: Record<string, number>
): U8G2CatalogFont[] {
    return fonts.map((f) => {
        const h = heights[f.name];
        return h > 0 ? { ...f, height: h, heightVerified: true } : f;
    });
}

// ── Filtering ────────────────────────────────────────────────────────────────

export interface CatalogFilterOptions {
    query?: string;
    charText?: string;
    glyphRanges?: ReadonlyMap<string, CodePointRange[]>;
    minHeight?: number;
    maxHeight?: number;
    modeFilter?: TriFilter;
    charsetFilter?: TriFilter;
}

export function filterCatalogFonts(
    fonts: U8G2CatalogFont[],
    options: CatalogFilterOptions
): U8G2CatalogFont[] {
    const query = (options.query ?? '').trim().toLowerCase();
    const charCodePoints = uniqueCodePoints(options.charText ?? '');
    const bounds = heightBounds(fonts);
    const hasHeightRange =
        bounds !== null && options.minHeight !== undefined && options.maxHeight !== undefined;
    const heightIsFullRange =
        hasHeightRange &&
        options.minHeight === bounds!.min &&
        options.maxHeight === bounds!.max;

    return fonts.filter((f) => {
        if (query && !f.name.toLowerCase().includes(query)) return false;
        if (
            charCodePoints.length > 0 &&
            !fontHasAllCodePoints(options.glyphRanges?.get(f.name), charCodePoints)
        ) {
            return false;
        }
        if (hasHeightRange) {
            if (f.height === 0) {
                if (!heightIsFullRange) return false;
            } else if (f.height < options.minHeight! || f.height > options.maxHeight!) {
                return false;
            }
        }
        if (options.modeFilter && !matchesTriState(f.mode, options.modeFilter)) return false;
        if (options.charsetFilter && !matchesTriState(f.charsetKey, options.charsetFilter)) return false;
        return true;
    });
}

// ── Unicode blocks ───────────────────────────────────────────────────────────

export interface UnicodeBlock {
    id: string;
    start: number;
    end: number;
    en: string;
    zh: string;
}

export const UNICODE_BLOCKS: UnicodeBlock[] = [
    { id: 'basic-latin', start: 0x0000, end: 0x007f, en: 'Basic Latin', zh: '基本拉丁' },
    { id: 'latin1', start: 0x0080, end: 0x00ff, en: 'Latin-1 Supplement', zh: '拉丁-1 补充' },
    { id: 'latin-ext', start: 0x0100, end: 0x024f, en: 'Latin Extended', zh: '拉丁扩展' },
    { id: 'greek', start: 0x0370, end: 0x03ff, en: 'Greek and Coptic', zh: '希腊和科普特' },
    { id: 'cyrillic', start: 0x0400, end: 0x04ff, en: 'Cyrillic', zh: '西里尔字母' },
    { id: 'cyrillic-supp', start: 0x0500, end: 0x052f, en: 'Cyrillic Supplement', zh: '西里尔补充' },
    { id: 'hebrew', start: 0x0590, end: 0x05ff, en: 'Hebrew', zh: '希伯来文' },
    { id: 'arabic', start: 0x0600, end: 0x06ff, en: 'Arabic', zh: '阿拉伯文' },
    { id: 'hangul-jamo', start: 0x1100, end: 0x11ff, en: 'Hangul Jamo', zh: '韩文字母' },
    { id: 'general-punct', start: 0x2000, end: 0x206f, en: 'General Punctuation', zh: '通用标点' },
    { id: 'currency', start: 0x20a0, end: 0x20cf, en: 'Currency Symbols', zh: '货币符号' },
    { id: 'letterlike', start: 0x2100, end: 0x214f, en: 'Letterlike Symbols', zh: '类字母符号' },
    { id: 'arrows', start: 0x2190, end: 0x21ff, en: 'Arrows', zh: '箭头' },
    { id: 'math', start: 0x2200, end: 0x22ff, en: 'Mathematical Operators', zh: '数学运算符' },
    { id: 'misc-tech', start: 0x2300, end: 0x23ff, en: 'Miscellaneous Technical', zh: '杂项技术' },
    { id: 'box-drawing', start: 0x2500, end: 0x257f, en: 'Box Drawing', zh: '制表符' },
    { id: 'block-elements', start: 0x2580, end: 0x259f, en: 'Block Elements', zh: '方块元素' },
    { id: 'geometric', start: 0x25a0, end: 0x25ff, en: 'Geometric Shapes', zh: '几何图形' },
    { id: 'misc-symbols', start: 0x2600, end: 0x26ff, en: 'Miscellaneous Symbols', zh: '杂项符号' },
    { id: 'dingbats', start: 0x2700, end: 0x27bf, en: 'Dingbats', zh: '装饰符号' },
    { id: 'hiragana', start: 0x3040, end: 0x309f, en: 'Hiragana', zh: '平假名' },
    { id: 'katakana', start: 0x30a0, end: 0x30ff, en: 'Katakana', zh: '片假名' },
    { id: 'hangul-compat', start: 0x3130, end: 0x318f, en: 'Hangul Compatibility Jamo', zh: '韩文兼容字母' },
    { id: 'katakana-ext', start: 0x31f0, end: 0x31ff, en: 'Katakana Phonetic Extensions', zh: '片假名语音扩展' },
    { id: 'enclosed-cjk', start: 0x3200, end: 0x32ff, en: 'Enclosed CJK Letters', zh: '封闭式中日韩' },
    { id: 'cjk-compat', start: 0x3300, end: 0x33ff, en: 'CJK Compatibility', zh: '中日韩兼容' },
    { id: 'cjk-ext-a', start: 0x3400, end: 0x4dbf, en: 'CJK Unified Ext A', zh: '中日韩统一扩展A' },
    { id: 'cjk', start: 0x4e00, end: 0x9fff, en: 'CJK Unified Ideographs', zh: '中日韩统一汉字' },
    { id: 'hangul-ext-a', start: 0xa960, end: 0xa97f, en: 'Hangul Jamo Ext A', zh: '韩文字母扩展A' },
    { id: 'hangul-syllables', start: 0xac00, end: 0xd7af, en: 'Hangul Syllables', zh: '韩文音节' },
    { id: 'hangul-ext-b', start: 0xd7b0, end: 0xd7ff, en: 'Hangul Jamo Ext B', zh: '韩文字母扩展B' },
    { id: 'cjk-compat-ideographs', start: 0xf900, end: 0xfaff, en: 'CJK Compatibility Ideographs', zh: '中日韩兼容汉字' },
    { id: 'halfwidth-fullwidth', start: 0xff00, end: 0xffef, en: 'Halfwidth and Fullwidth Forms', zh: '半角和全角形式' },
];

export const OTHER_UNICODE_BLOCK: UnicodeBlock = {
    id: 'other',
    start: -1,
    end: -1,
    en: 'Other',
    zh: '其他',
};

export function getUnicodeBlock(cp: number): UnicodeBlock {
    for (const block of UNICODE_BLOCKS) {
        if (cp >= block.start && cp <= block.end) return block;
    }
    return OTHER_UNICODE_BLOCK;
}

export interface GlyphBlockGroup {
    block: UnicodeBlock;
    codePoints: number[];
}

/** Group code points (in encounter order) by their Unicode block. */
export function groupCodePointsByBlock(codePoints: Iterable<number>): GlyphBlockGroup[] {
    const groups = new Map<string, GlyphBlockGroup>();
    for (const cp of codePoints) {
        const block = getUnicodeBlock(cp);
        let group = groups.get(block.id);
        if (!group) {
            group = { block, codePoints: [] };
            groups.set(block.id, group);
        }
        group.codePoints.push(cp);
    }
    return [...groups.values()];
}

// ── Preview statistics ───────────────────────────────────────────────────────

export interface PreviewStats {
    /** Total characters (code points) in the text. */
    total: number;
    /** Characters (counting repeats) the font can render. */
    rendered: number;
    /** Each missing code point once, in order of first appearance. */
    missingCodePoints: number[];
    missingChars: string[];
}

/**
 * Exact render statistics for a preview text against a font's glyph set.
 * `rendered` counts every rendered character occurrence, so repeated
 * missing characters are not mistaken for rendered ones.
 */
export function previewStats(
    text: string,
    glyphs: ReadonlySet<number> | ReadonlyMap<number, unknown>
): PreviewStats {
    const cps = toCodePoints(text);
    const missing: number[] = [];
    let rendered = 0;
    for (const cp of cps) {
        if (glyphs.has(cp)) {
            rendered++;
        } else if (!missing.includes(cp)) {
            missing.push(cp);
        }
    }
    return {
        total: cps.length,
        rendered,
        missingCodePoints: missing,
        missingChars: missing.map(cpToChar),
    };
}
