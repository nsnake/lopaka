import {describe, expect, it, vi} from 'vitest';
import {parseFontName} from './catalog';
import {
    CATALOG_CACHE_KEY,
    clearCatalogCaches,
    loadCatalog,
    loadGlyphIndex,
    loadHeights,
    parseCatalogCache,
    parseGlyphIndex,
    parseHeights,
    serializeCatalogCache,
} from './data';

function memoryStorage() {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        store,
    };
}

const LIST_MD = [
    '- [u8g2_font_6x10_tr](https://github.com/olikraus/u8g2/wiki/fntgrpunifont#6x10) unifont',
    'u8g2_font_wqy12_t_gb2312 wqy (fntgrpchinese)',
].join('\n');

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

describe('catalog cache payload', () => {
    it('round-trips fonts and rejects malformed payloads', () => {
        const fonts = [parseFontName('u8g2_font_6x10_tr')!];
        const parsed = parseCatalogCache(serializeCatalogCache(fonts, 123));
        expect(parsed?.fetchedAt).toBe(123);
        expect(parsed?.fonts[0].name).toBe('u8g2_font_6x10_tr');
        expect(parseCatalogCache(null)).toBeNull();
        expect(parseCatalogCache('not json')).toBeNull();
        expect(parseCatalogCache('{"version":2,"fonts":[]}')).toBeNull();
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

describe('loadCatalog caching', () => {
    it('fetches the Wiki list once, then serves the cache', async () => {
        clearCatalogCaches(null);
        const storage = memoryStorage();
        const fetchImpl = fakeFetch({
            'https://raw.githubusercontent.com/wiki/olikraus/u8g2/fntlistall.md': LIST_MD,
            '/u8g2-fonts/heights.json': JSON.stringify({heights: {u8g2_font_6x10_tr: 10}}),
        });

        const first = await loadCatalog({fetchImpl: fetchImpl as typeof fetch, storage});
        expect(first.fromCache).toBe(false);
        expect(first.fonts).toHaveLength(2);
        expect(first.fonts[0].height).toBe(10);
        expect(storage.store.has(CATALOG_CACHE_KEY)).toBe(true);

        const second = await loadCatalog({fetchImpl: fetchImpl as typeof fetch, storage});
        expect(second.fromCache).toBe(true);
        expect(second.fetchedAt).toBe(first.fetchedAt);
        // Wiki list fetched exactly once across both loads.
        const listCalls = fetchImpl.mock.calls.filter(([u]) => String(u).includes('fntlistall'));
        expect(listCalls).toHaveLength(1);
    });

    it('forceRefresh discards the cache and fetches again', async () => {
        const storage = memoryStorage();
        storage.setItem(
            CATALOG_CACHE_KEY,
            serializeCatalogCache([parseFontName('u8g2_font_stale_tr')!], 1)
        );
        const fetchImpl = fakeFetch({
            'https://raw.githubusercontent.com/wiki/olikraus/u8g2/fntlistall.md': LIST_MD,
        });
        const result = await loadCatalog({fetchImpl: fetchImpl as typeof fetch, storage, forceRefresh: true});
        expect(result.fromCache).toBe(false);
        expect(result.fonts.map((f) => f.name)).not.toContain('u8g2_font_stale_tr');
    });

    it('still loads when the heights file is missing', async () => {
        clearCatalogCaches(null);
        const storage = memoryStorage();
        const fetchImpl = fakeFetch({
            'https://raw.githubusercontent.com/wiki/olikraus/u8g2/fntlistall.md': LIST_MD,
        });
        const result = await loadCatalog({fetchImpl: fetchImpl as typeof fetch, storage});
        expect(result.fonts).toHaveLength(2);
        expect(result.fonts[0].height).toBe(0);
    });
});

describe('memoised static data', () => {
    it('fetches heights and glyph index once until cleared', async () => {
        clearCatalogCaches(null);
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

        clearCatalogCaches(null);
        await loadHeights({fetchImpl: fetchImpl as typeof fetch});
        expect(fetchImpl.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('heights'))).toHaveLength(2);
    });
});
