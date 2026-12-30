#!/usr/bin/env node
/**
 * Generate the static U8g2 font catalog data served by the font browser:
 *
 *   public/u8g2-fonts/catalog.json      {version, generatedAt, fonts: [{name, wikiUrl, groupSlug}]}
 *   public/u8g2-fonts/heights.json      {generatedAt, heights: {symbol: px}}
 *   public/u8g2-fonts/glyph-index.json  {version, generatedAt, fonts: {symbol: {ranges, count}}}
 *
 * The upstream font list and every `.c` font source are fetched from the
 * U8g2 project (Wiki list + jsDelivr CDN). Height comes from the 23-byte
 * font header (ascent byte 13 + |descent byte 14|); glyph coverage is the
 * set of code points reachable by walking the 8-bit section and the
 * Unicode directory section by their jump sizes, sanity-checked against
 * each glyph header's width/height fields.
 *
 * Run:  node tools/font-catalog/generate-catalog.js
 *       node tools/font-catalog/generate-catalog.js --catalog-only
 *         (only rewrite catalog.json from the upstream list; skip the
 *         per-font .c fetches used for heights/glyph coverage)
 * Requires Node 18+ (built-in fetch). Regenerate when the upstream list
 * grows; the generated files are committed under public/u8g2-fonts/.
 */
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const FONT_LIST_URL = 'https://raw.githubusercontent.com/wiki/olikraus/u8g2/fntlistallplain.md';
const FONT_BASE = 'https://cdn.jsdelivr.net/gh/olikraus/u8g2@master/tools/font/build/single_font_files';
/** Fallback for very large fonts the CDN refuses to serve (HTTP 403). */
const FONT_BASE_RAW = 'https://raw.githubusercontent.com/olikraus/u8g2/master/tools/font/build/single_font_files';
const CONCURRENCY = 20;
const FONT_TIMEOUT_MS = 20000;
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'u8g2-fonts');

// The three helpers below mirror `normalizeWikiUrl`, `normalizeGroupSlug`
// and the extraction loop of `parseFontListMarkdown` in
// `src/font-browser/catalog.ts`. Only the per-font {name, wikiUrl,
// groupSlug} triples are stored in catalog.json; decomposition into
// family/mode/charset stays client-side in `parseFontName`, so the two
// implementations only need to agree on this extraction, not on naming.
function normalizeWikiUrl(href) {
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

function normalizeGroupSlug(raw) {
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

function parseFontList(text) {
    const seen = new Set();
    const wikiByName = new Map();
    const groupByName = new Map();
    const out = [];

    for (const line of text.split('\n')) {
        const linkRe = /\[(u8g2_font_\w+)\]\(([^)]+)\)/g;
        let lm;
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
            out.push({
                name,
                wikiUrl: wikiByName.get(name) ?? null,
                groupSlug: groupByName.get(name) ?? null,
            });
        }
    }
    return out;
}

/** Unescape the C string literals of a .c font source into its byte array. */
function parseCFontBytes(text) {
    const decl = text.match(/const\s+uint8_t\s+\w+\s*\[[^\]]*\][\s\S]{0,200}?=\s*/m);
    let afterEq;
    if (decl) {
        afterEq = text.slice(decl.index + decl[0].length);
    } else {
        const eq = text.match(/[)\]]\s*=/);
        if (!eq) return new Uint8Array(0);
        afterEq = text.slice(eq.index + eq[0].length);
    }
    const bytes = [];
    const esc = {n: 10, r: 13, t: 9, '0': 0, '\\': 92, '"': 34, "'": 39};
    for (const m of afterEq.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        const s = m[1];
        let i = 0;
        while (i < s.length) {
            if (s[i] !== '\\') {
                bytes.push(s.codePointAt(i));
                i++;
                continue;
            }
            i++;
            if (i >= s.length) break;
            if (s[i] === 'x') {
                bytes.push(parseInt(s.slice(i + 1, i + 3), 16) || 0);
                i += 3;
            } else if (s[i] >= '0' && s[i] <= '7') {
                let j = i;
                while (j < i + 3 && j < s.length && s[j] >= '0' && s[j] <= '7') j++;
                bytes.push(parseInt(s.slice(i, j), 8));
                i = j;
            } else {
                bytes.push(esc[s[i]] !== undefined ? esc[s[i]] : s.codePointAt(i));
                i++;
            }
        }
    }
    return new Uint8Array(bytes);
}

const toS8 = (b) => (b >= 0x80 ? b - 0x100 : b);
const u16beAt = (bytes, pos) => (bytes[pos] << 8) | bytes[pos + 1];

/** Read just the glyph width/height header fields (LSB-first bit stream). */
function glyphSizeSane(hdr, bytes, offset) {
    let bitPos = 0;
    const getUnsigned = (cnt) => {
        let val = 0;
        for (let i = 0; i < cnt; i++) {
            const idx = offset + (bitPos >> 3);
            const b = idx < bytes.length ? bytes[idx] : 0;
            if ((b >> (bitPos & 7)) & 1) val |= 1 << i;
            bitPos++;
        }
        return val;
    };
    const w = getUnsigned(hdr.bitsPerCharWidth);
    const h = getUnsigned(hdr.bitsPerCharHeight);
    return w <= 128 && h <= 128;
}

function collectCodePoints(bytes) {
    if (bytes.length < 23) return {height: 0, codePoints: []};
    const hdr = {
        bitsPerCharWidth: bytes[4],
        bitsPerCharHeight: bytes[5],
        startPosUpperA: u16beAt(bytes, 17),
        startPosLowerA: u16beAt(bytes, 19),
        startPosUnicode: u16beAt(bytes, 21),
    };
    const ascent = bytes[13];
    const descent = Math.abs(toS8(bytes[14]));
    const height = ascent + descent > 0 ? ascent + descent : Math.abs(toS8(bytes[10]));

    const base8Start = 23;
    const upperStart = 23 + hdr.startPosUpperA;
    const lowerStart = 23 + hdr.startPosLowerA;
    const unicodeStart = 23 + hdr.startPosUnicode;
    const hasUnicode = hdr.startPosUnicode > 0 && unicodeStart < bytes.length;
    const section8End = hasUnicode ? unicodeStart : bytes.length;

    const cps = new Set();
    const walk8 = (start) => {
        let p = start;
        let safety = 0;
        while (p + 1 < section8End && p + 1 < bytes.length && bytes[p] !== 0 && safety++ < 2000) {
            const jumpSize = bytes[p + 1];
            if (jumpSize === 0) break;
            if (glyphSizeSane(hdr, bytes, p + 2)) cps.add(bytes[p]);
            p += jumpSize;
        }
    };
    walk8(base8Start);
    if (upperStart !== base8Start && upperStart < section8End) walk8(upperStart);
    if (lowerStart !== base8Start && lowerStart !== upperStart && lowerStart < section8End) walk8(lowerStart);

    if (hasUnicode) {
        // Directory of [cumulative offset u16be][last encoding u16be],
        // terminated by lastEnc 0xFFFF; each entry points at a block of
        // [encoding u16be][jumpSize u8][glyph bits...].
        let font = unicodeStart;
        let p = unicodeStart;
        for (let i = 0; i < 1024; i++) {
            if (p + 3 >= bytes.length) break;
            const off = u16beAt(bytes, p);
            const lastEnc = u16beAt(bytes, p + 2);
            p += 4;
            font += off;
            if (font > bytes.length) break;
            let g = font;
            let safety = 0;
            while (g + 2 < bytes.length && bytes[g] + bytes[g + 1] !== 0 && safety++ < 12000) {
                const enc = u16beAt(bytes, g);
                if (enc === 0) break;
                const jumpSize = bytes[g + 2];
                if (jumpSize === 0) break;
                if (glyphSizeSane(hdr, bytes, g + 3)) cps.add(enc);
                g += jumpSize;
            }
            if (lastEnc === 0xffff) break;
        }
    }
    return {height, codePoints: [...cps].sort((a, b) => a - b)};
}

function buildRanges(sortedCps) {
    if (sortedCps.length === 0) return [];
    const ranges = [];
    let start = sortedCps[0];
    let end = sortedCps[0];
    for (let i = 1; i < sortedCps.length; i++) {
        if (sortedCps[i] === end + 1) end = sortedCps[i];
        else {
            ranges.push([start, end]);
            start = end = sortedCps[i];
        }
    }
    ranges.push([start, end]);
    return ranges;
}

async function fetchText(url, timeoutMs) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error(`timeout ${url}`)), timeoutMs);
    try {
        const res = await fetch(url, {signal: ac.signal});
        if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
        return await res.text();
    } finally {
        clearTimeout(timer);
    }
}

async function withConcurrency(items, concurrency, fn) {
    let next = 0;
    const workers = Array.from({length: Math.min(concurrency, items.length)}, async () => {
        while (next < items.length) {
            const i = next++;
            await fn(items[i], i);
        }
    });
    await Promise.all(workers);
}

async function main() {
    const catalogOnly = process.argv.includes('--catalog-only');
    process.stderr.write('Fetching font list... ');
    const listText = await fetchText(FONT_LIST_URL, 30000);
    const entries = parseFontList(listText);
    if (entries.length === 0) {
        throw new Error(`No fonts parsed from ${FONT_LIST_URL}`);
    }
    const names = entries.map((e) => e.name);
    process.stderr.write(`${names.length} fonts\n`);

    await mkdir(OUT_DIR, {recursive: true});
    if (catalogOnly) {
        await writeFile(
            path.join(OUT_DIR, 'catalog.json'),
            JSON.stringify({version: 1, generatedAt: new Date().toISOString(), fonts: entries}),
            'utf8'
        );
        process.stderr.write(`Done. ${entries.length} catalog entries -> ${OUT_DIR}/catalog.json\n`);
        return;
    }

    const heights = {};
    const fonts = {};
    let done = 0;
    let ok = 0;
    let fail = 0;
    const startedAt = Date.now();

    await withConcurrency(names, CONCURRENCY, async (name) => {
        try {
            let text;
            try {
                text = await fetchText(`${FONT_BASE}/${name}.c`, FONT_TIMEOUT_MS);
            } catch {
                text = await fetchText(`${FONT_BASE_RAW}/${name}.c`, FONT_TIMEOUT_MS);
            }
            const {height, codePoints} = collectCodePoints(parseCFontBytes(text));
            if (height > 0) heights[name] = height;
            if (codePoints.length > 0) {
                fonts[name] = {ranges: buildRanges(codePoints), count: codePoints.length};
                ok++;
            } else {
                fail++;
            }
        } catch (e) {
            fail++;
            process.stderr.write(`\nFAIL ${name}: ${e.message}`);
        }
        done++;
        if (done % 100 === 0 || done === names.length) {
            const elapsed = Math.round((Date.now() - startedAt) / 1000);
            process.stderr.write(`\r${done}/${names.length} (ok=${ok} fail=${fail}, ${elapsed}s)`);
        }
    });

    const generatedAt = new Date().toISOString();
    await writeFile(
        path.join(OUT_DIR, 'catalog.json'),
        JSON.stringify({version: 1, generatedAt, fonts: entries}),
        'utf8'
    );
    await writeFile(
        path.join(OUT_DIR, 'heights.json'),
        JSON.stringify({generatedAt, heights}),
        'utf8'
    );
    await writeFile(
        path.join(OUT_DIR, 'glyph-index.json'),
        JSON.stringify({version: 1, generatedAt, fonts}),
        'utf8'
    );
    process.stderr.write(
        `\nDone. ${Object.keys(heights).length} heights, ${ok} indexed fonts, ${fail} failures -> ${OUT_DIR}\n`
    );
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
