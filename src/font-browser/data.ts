/**
 * Browser data layer for the U8g2 font catalog.
 *
 * All catalog data is generated ahead of time by
 * `tools/font-catalog/generate-catalog.js` and served as static files
 * under `/u8g2-fonts/`:
 *  - font list (`catalog.json`): the upstream Wiki list parsed at
 *    generation time (name + wiki link + group per font), with the
 *    generation timestamp. Clients fetch this same-origin file (the
 *    server's HTTP cache headers handle repeat visits) instead of
 *    pulling the Wiki at runtime, and nothing is persisted in
 *    localStorage. Entries are decomposed into catalog metadata here
 *    via `parseFontName`.
 *  - pixel heights and glyph coverage (`heights.json`,
 *    `glyph-index.json`): fetched lazily (heights on catalog load,
 *    coverage only when a character search is used) and memoised for
 *    the page session. Manual refresh re-fetches them with
 *    `cache: 'no-cache'`.
 *
 * Font `.c` files themselves are loaded through the configured font base
 * (CDN or the local font service) by the draw/fonts loaders.
 */
import {applyHeights, CodePointRange, parseFontName, U8G2CatalogFont} from './catalog';

export const CATALOG_URL = '/u8g2-fonts/catalog.json';
export const HEIGHTS_URL = '/u8g2-fonts/heights.json';
export const GLYPH_INDEX_URL = '/u8g2-fonts/glyph-index.json';

/** localStorage key used by the pre-static catalog cache; cleaned up on sight. */
const LEGACY_CATALOG_CACHE_KEY = 'lopaka_u8g2_catalog_v1';

export interface StaticCatalogEntry {
    name: string;
    wikiUrl?: string | null;
    groupSlug?: string | null;
}

export interface StaticCatalogPayload {
    version: 1;
    generatedAt: string;
    fonts: StaticCatalogEntry[];
}

export interface ParsedStaticCatalog {
    /** Catalog generation time (ms epoch), from the file's `generatedAt`. */
    fetchedAt: number;
    fonts: U8G2CatalogFont[];
}

/**
 * Parse the generated static catalog payload into decomposed font entries.
 * Returns null for anything unrecognised or yielding no usable fonts.
 */
export function parseStaticCatalog(json: unknown): ParsedStaticCatalog | null {
    const payload = json as StaticCatalogPayload | null | undefined;
    if (!payload || payload.version !== 1 || !Array.isArray(payload.fonts)) return null;
    if (typeof payload.generatedAt !== 'string') return null;
    const fetchedAt = Date.parse(payload.generatedAt);
    if (!Number.isFinite(fetchedAt)) return null;
    const fonts = payload.fonts.flatMap((entry) => {
        if (!entry || typeof entry.name !== 'string') return [];
        const font = parseFontName(
            entry.name,
            typeof entry.wikiUrl === 'string' ? entry.wikiUrl : null,
            typeof entry.groupSlug === 'string' ? entry.groupSlug : null
        );
        return font ? [font] : [];
    });
    if (fonts.length === 0) return null;
    return {fetchedAt, fonts};
}

/** Parse the generated heights file into a symbol -> pixel height map. */
export function parseHeights(json: unknown): Record<string, number> {
    const heights = (json as {heights?: Record<string, number>})?.heights;
    if (!heights || typeof heights !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [name, h] of Object.entries(heights)) {
        if (typeof h === 'number' && h > 0) out[name] = h;
    }
    return out;
}

/** Parse the generated glyph index into a symbol -> coverage ranges map. */
export function parseGlyphIndex(json: unknown): Map<string, CodePointRange[]> {
    const fonts = (json as {fonts?: Record<string, {ranges?: unknown}>})?.fonts;
    const map = new Map<string, CodePointRange[]>();
    if (!fonts || typeof fonts !== 'object') return map;
    for (const [name, entry] of Object.entries(fonts)) {
        const ranges = (entry as {ranges?: unknown})?.ranges;
        if (
            Array.isArray(ranges) &&
            ranges.every(
                (r) => Array.isArray(r) && r.length === 2 && typeof r[0] === 'number' && typeof r[1] === 'number'
            ) &&
            ranges.length > 0
        ) {
            map.set(name, ranges as CodePointRange[]);
        }
    }
    return map;
}

export interface CatalogLoadResult {
    fonts: U8G2CatalogFont[];
    /** Generation time of the static catalog file (ms epoch). */
    fetchedAt: number;
    /** Always true: the list comes from the server-generated static catalog. */
    fromCache: boolean;
}

export interface FontCatalogDataOptions {
    /** When true, ignore the in-memory memo and HTTP cache and re-fetch. */
    forceRefresh?: boolean;
    fetchImpl?: typeof fetch;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

let catalogMemo: ParsedStaticCatalog | null = null;
let heightsCache: Record<string, number> | null = null;
let glyphIndexCache: Map<string, CodePointRange[]> | null = null;

/** Drop every in-memory catalog cache (manual refresh). */
export function clearCatalogCaches(): void {
    catalogMemo = null;
    heightsCache = null;
    glyphIndexCache = null;
    try {
        // One-time cleanup of the pre-static localStorage catalog cache.
        defaultStorage()?.removeItem(LEGACY_CATALOG_CACHE_KEY);
    } catch {
        // Storage may be unavailable; the in-memory caches are already gone.
    }
}

async function fetchJson(
    url: string,
    fetchImpl: typeof fetch,
    forceRefresh: boolean
): Promise<unknown> {
    const res = await fetchImpl(url, forceRefresh ? {cache: 'no-cache'} : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.json();
}

/**
 * Load the full font catalog from the server-generated static file
 * (memoised for the page session, with heights applied when available).
 * `forceRefresh` drops the memo and re-fetches with `cache: 'no-cache'`,
 * revalidating the static file against the server.
 */
export async function loadCatalog(options: FontCatalogDataOptions = {}): Promise<CatalogLoadResult> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const forceRefresh = options.forceRefresh ?? false;

    if (!catalogMemo || forceRefresh) {
        const parsed = parseStaticCatalog(await fetchJson(CATALOG_URL, fetchImpl, forceRefresh));
        if (!parsed) {
            throw new Error(`Invalid font catalog at ${CATALOG_URL}`);
        }
        catalogMemo = parsed;
    }

    return {
        fonts: await withHeights(catalogMemo.fonts, fetchImpl, forceRefresh),
        fetchedAt: catalogMemo.fetchedAt,
        fromCache: true,
    };
}

async function withHeights(
    fonts: U8G2CatalogFont[],
    fetchImpl: typeof fetch,
    forceRefresh: boolean
): Promise<U8G2CatalogFont[]> {
    const heights = await loadHeights({fetchImpl, forceRefresh}).catch(() => null);
    return heights ? applyHeights(fonts, heights) : fonts;
}

/** Load pixel heights (memoised); failures yield an empty map. */
export async function loadHeights(
    options: Pick<FontCatalogDataOptions, 'fetchImpl' | 'forceRefresh'> = {}
): Promise<Record<string, number>> {
    if (heightsCache && !options.forceRefresh) return heightsCache;
    const fetchImpl = options.fetchImpl ?? fetch;
    const json = await fetchJson(HEIGHTS_URL, fetchImpl, options.forceRefresh ?? false);
    heightsCache = parseHeights(json);
    return heightsCache;
}

/** Load glyph coverage ranges (memoised); failures yield an empty map. */
export async function loadGlyphIndex(
    options: Pick<FontCatalogDataOptions, 'fetchImpl' | 'forceRefresh'> = {}
): Promise<Map<string, CodePointRange[]>> {
    if (glyphIndexCache && !options.forceRefresh) return glyphIndexCache;
    const fetchImpl = options.fetchImpl ?? fetch;
    const json = await fetchJson(GLYPH_INDEX_URL, fetchImpl, options.forceRefresh ?? false);
    glyphIndexCache = parseGlyphIndex(json);
    return glyphIndexCache;
}
