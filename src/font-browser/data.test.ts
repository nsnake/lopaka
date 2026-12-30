import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {wikiUrlForFont} from './catalog';
import {
    CATALOG_URL,
    clearCatalogCaches,
    loadCatalog,
    loadGlyphIndex,
    loadHeights,
    parseGlyphIndex,
    parseHeights,
    parseStaticCatalog,
} from './data';

const GENERATED_AT = '2026-01-15T12:00:00.000Z';

function staticCatalogBody(fonts: unknown): string {
    return JSON.stringify({version: 1, generatedAt: GENERATED_AT, fonts});
}

const STATIC_CATALOG = staticCatalogBody([
    {
        name: 'u8g2_font_6x10_tr',
        wikiUrl: 'https://github.com/olikraus/u8g2/wiki/fntgrpunifont#6x10',
        groupSlug: null,
    },
    {name: 'u8g2_font_wqy12_t_gb2312', wikiUrl: null, groupSlug: 'chinese'},
    // Un-decomposable and malformed entries are dropped by the parser.
    {name: 'u8g2_font_foo', wikiUrl: null, groupSlug: null},
    {wikiUrl: null},
]);

function fakeFetch(responses: Record<string, string>) {
    return vi.fn(async (url: string) => {
        const body = responses[url];
        if (body === undefined) {
            return {ok: false, status: 404, text: async () => '', json: async () => ({})} as Response;
        }
        return {
            ok: true,
            status: 200,
            text: async () => body,
            json: async () => JSON.parse(body),
        } as Response;
    });
}

describe('parseStaticCatalog', () => {
    it('decomposes entries and rejects malformed payloads', () => {
        const parsed = parseStaticCatalog(JSON.parse(STATIC_CATALOG));
        expect(parsed?.fetchedAt).toBe(Date.parse(GENERATED_AT));
        expect(parsed?.fonts.map((f) => f.name)).toEqual(['u8g2_font_6x10_tr', 'u8g2_font_wqy12_t_gb2312']);
        expect(parsed?.fonts[0].wikiUrl).toContain('fntgrpunifont');
        expect(parsed?.fonts[1].groupSlug).toBe('chinese');
        expect(wikiUrlForFont(parsed!.fonts[1])).toContain('fntgrpchinese');

        expect(parseStaticCatalog(null)).toBeNull();
        expect(parseStaticCatalog(undefined)).toBeNull();
        expect(parseStaticCatalog({version: 2, generatedAt: GENERATED_AT, fonts: []})).toBeNull();
        expect(parseStaticCatalog({version: 1, generatedAt: GENERATED_AT, fonts: []})).toBeNull();
        expect(parseStaticCatalog({version: 1, generatedAt: 'not-a-date', fonts: [{name: 'u8g2_font_6x10_tr'}]})).toBeNull();
        expect(parseStaticCatalog({version: 1, generatedAt: GENERATED_AT, fonts: 'nope'})).toBeNull();
    });

    it('parses the committed generated catalog', () => {
        const raw = readFileSync(join(process.cwd(), 'public/u8g2-fonts/catalog.json'), 'utf8');
        const parsed = parseStaticCatalog(JSON.parse(raw));
        expect(parsed).not.toBeNull();
        expect(parsed!.fonts.length).toBeGreaterThan(2000);
        expect(parsed!.fonts.map((f) => f.name)).toContain('u8g2_font_wqy12_t_gb2312');
        expect(Number.isFinite(parsed!.fetchedAt)).toBe(true);
    });
});

describe('static data parsers', () => {
    it('keeps only positive numeric heights', () => {
        expect(parseHeights({heights: {a: 10, b: 0, c: 'x'}})).toEqual({a: 10});
        expect(parseHeights(null)).toEqual({});
    });

    it('keeps only well-formed non-empty ranges', () => {
        const map = parseGlyphIndex({
            fonts: {
                good: {ranges: [[65, 90]], count: 26},
                empty: {ranges: [], count: 0},
                broken: {ranges: [['a', 1]], count: 1},
            },
        });
        expect([...map.keys()]).toEqual(['good']);
        expect(map.get('good')).toEqual([[65, 90]]);
    });
});

describe('loadCatalog', () => {
    it('fetches the static catalog once per session, then serves the memo', async () => {
        clearCatalogCaches();
        const fetchImpl = fakeFetch({
            [CATALOG_URL]: STATIC_CATALOG,
            '/u8g2-fonts/heights.json': JSON.stringify({heights: {u8g2_font_6x10_tr: 10}}),
        });

        const first = await loadCatalog({fetchImpl: fetchImpl as typeof fetch});
        expect(first.fromCache).toBe(true);
        expect(first.fetchedAt).toBe(Date.parse(GENERATED_AT));
        expect(first.fonts).toHaveLength(2);
        expect(first.fonts[0].height).toBe(10);

        const second = await loadCatalog({fetchImpl: fetchImpl as typeof fetch});
        expect(second.fetchedAt).toBe(first.fetchedAt);
        const catalogCalls = fetchImpl.mock.calls.filter(([u]) => String(u) === CATALOG_URL);
        expect(catalogCalls).toHaveLength(1);
    });

    it('forceRefresh and clearCatalogCaches re-fetch the static catalog', async () => {
        clearCatalogCaches();
        const fetchImpl = fakeFetch({
            [CATALOG_URL]: STATIC_CATALOG,
        });

        await loadCatalog({fetchImpl: fetchImpl as typeof fetch});
        await loadCatalog({fetchImpl: fetchImpl as typeof fetch, forceRefresh: true});
        clearCatalogCaches();
        await loadCatalog({fetchImpl: fetchImpl as typeof fetch});

        const catalogCalls = fetchImpl.mock.calls.filter(([u]) => String(u) === CATALOG_URL);
        expect(catalogCalls).toHaveLength(3);
    });

    it('throws when the static catalog yields no fonts', async () => {
        clearCatalogCaches();
        const fetchImpl = fakeFetch({
            [CATALOG_URL]: staticCatalogBody([]),
        });

        await expect(loadCatalog({fetchImpl: fetchImpl as typeof fetch})).rejects.toThrow(
            `Invalid font catalog at ${CATALOG_URL}`
        );
    });

    it('still loads when the heights file is missing', async () => {
        clearCatalogCaches();
        const fetchImpl = fakeFetch({
            [CATALOG_URL]: STATIC_CATALOG,
        });
        const result = await loadCatalog({fetchImpl: fetchImpl as typeof fetch});
        expect(result.fonts).toHaveLength(2);
        expect(result.fonts[0].height).toBe(0);
    });

    it('clearCatalogCaches removes the legacy localStorage catalog cache', () => {
        localStorage.setItem('lopaka_u8g2_catalog_v1', 'stale');
        clearCatalogCaches();
        expect(localStorage.getItem('lopaka_u8g2_catalog_v1')).toBeNull();
    });
});

describe('memoised static data', () => {
    it('fetches heights and glyph index once until cleared', async () => {
        clearCatalogCaches();
        const fetchImpl = fakeFetch({
            '/u8g2-fonts/heights.json': JSON.stringify({heights: {a: 7}}),
            '/u8g2-fonts/glyph-index.json': JSON.stringify({fonts: {a: {ranges: [[65, 65]]}}}),
        });
        await loadHeights({fetchImpl: fetchImpl as typeof fetch});
        await loadHeights({fetchImpl: fetchImpl as typeof fetch});
        await loadGlyphIndex({fetchImpl: fetchImpl as typeof fetch});
        await loadGlyphIndex({fetchImpl: fetchImpl as typeof fetch});
        const calls = fetchImpl.mock.calls.map(([u]) => String(u));
        expect(calls.filter((u) => u.includes('heights'))).toHaveLength(1);
        expect(calls.filter((u) => u.includes('glyph-index'))).toHaveLength(1);

        clearCatalogCaches();
        await loadHeights({fetchImpl: fetchImpl as typeof fetch});
        expect(fetchImpl.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('heights'))).toHaveLength(2);
    });
});
