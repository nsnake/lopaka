/**
 * Parser for U8g2 binary font .c sources into a Lopaka FontPack.
 *
 * The .c file stores the font as a C string literal byte array. The binary
 * layout (23-byte header, 8-bit glyph section and Unicode glyph section) is
 * the format consumed by U8g2 on the device, so glyphs decoded here match the
 * exact font variant (including Chinese subset fonts) rather than a base BDF.
 */

export interface U8G2CFontParseResult {
    pack: FontPack;
    symbol: string | null;
    fontAscent: number;
    fontDescent: number;
}

interface U8G2Header {
    bitsPer0: number;
    bitsPer1: number;
    bitsPerCharWidth: number;
    bitsPerCharHeight: number;
    bitsPerCharX: number;
    bitsPerCharY: number;
    bitsPerDeltaX: number;
    ascent: number;
    descent: number;
    startPosUpperA: number;
    startPosLowerA: number;
    startPosUnicode: number;
}

interface RawGlyph {
    dwidth: number;
    bbxW: number;
    bbxH: number;
    bbxX: number;
    bbxY: number;
    /** Flattened rows, MSB first, ceil(bbxW / 8) bytes per row. */
    bytes: number[];
}

function toS8(b: number): number {
    return b >= 0x80 ? b - 0x100 : b;
}

function u16beAt(bytes: Uint8Array, pos: number): number {
    return (bytes[pos] << 8) | bytes[pos + 1];
}

/** Extract the C array symbol declared by a U8g2 .c font source. */
export function extractU8G2Symbol(text: string): string | null {
    const section = text.match(/U8G2_FONT_SECTION\("([^"]+)"\)/);
    if (section) {
        return section[1];
    }
    const decl = text.match(/const\s+uint8_t\s+(\w+)\s*\[/);
    return decl ? decl[1] : null;
}

/**
 * Convert the C source text of a U8g2 font into its binary byte array by
 * unescaping every string literal after the array initializer.
 */
export function parseCFontBytes(text: string): Uint8Array {
    const declMatch = text.match(/const\s+uint8_t\s+\w+\s*\[[^\]]*\][\s\S]{0,200}?=\s*/m);
    let afterEq: string;
    if (declMatch) {
        afterEq = text.slice(declMatch.index + declMatch[0].length);
    } else {
        const eqMatch = text.match(/[)\]]\s*=/);
        if (!eqMatch || eqMatch.index === undefined) {
            return new Uint8Array(0);
        }
        afterEq = text.slice(eqMatch.index + eqMatch[0].length);
    }

    const bytes: number[] = [];
    const strRe = /"((?:[^"\\]|\\.)*)"/g;
    let m: RegExpExecArray | null;
    while ((m = strRe.exec(afterEq)) !== null) {
        const s = m[1];
        let i = 0;
        while (i < s.length) {
            if (s[i] === '\\') {
                i++;
                if (i >= s.length) {
                    break;
                }
                if (s[i] === 'x') {
                    bytes.push(parseInt(s.slice(i + 1, i + 3), 16) || 0);
                    i += 3;
                } else if (s[i] >= '0' && s[i] <= '7') {
                    let j = i;
                    while (j < i + 3 && j < s.length && s[j] >= '0' && s[j] <= '7') {
                        j++;
                    }
                    bytes.push(parseInt(s.slice(i, j), 8));
                    i = j;
                } else {
                    const esc: Record<string, number> = {n: 10, r: 13, t: 9, '0': 0, '\\': 92, '"': 34, "'": 39};
                    bytes.push(esc[s[i]] !== undefined ? esc[s[i]] : s.codePointAt(i));
                    i++;
                }
            } else {
                bytes.push(s.codePointAt(i));
                i++;
            }
        }
    }
    return new Uint8Array(bytes);
}

function parseU8G2Header(bytes: Uint8Array): U8G2Header {
    return {
        bitsPer0: bytes[2],
        bitsPer1: bytes[3],
        bitsPerCharWidth: bytes[4],
        bitsPerCharHeight: bytes[5],
        bitsPerCharX: bytes[6],
        bitsPerCharY: bytes[7],
        bitsPerDeltaX: bytes[8],
        ascent: bytes[13],
        descent: toS8(bytes[14]),
        startPosUpperA: u16beAt(bytes, 17),
        startPosLowerA: u16beAt(bytes, 19),
        startPosUnicode: u16beAt(bytes, 21),
    };
}

/** LSB-first bit reader over the glyph data, as used by the U8g2 format. */
function makeBitStream(bytes: Uint8Array, byteOffset: number) {
    let bitPos = 0;
    function getUnsigned(cnt: number): number {
        let val = 0;
        for (let i = 0; i < cnt; i++) {
            const bIdx = byteOffset + Math.floor(bitPos / 8);
            const b = bIdx < bytes.length ? bytes[bIdx] : 0;
            if ((b >> (bitPos % 8)) & 1) {
                val |= 1 << i;
            }
            bitPos++;
        }
        return val;
    }
    function getSigned(cnt: number): number {
        if (cnt === 0) {
            return 0;
        }
        const val = getUnsigned(cnt);
        return val - (1 << (cnt - 1));
    }
    return {getUnsigned, getSigned};
}

function decodeU8G2Glyph(hdr: U8G2Header, bytes: Uint8Array, byteOffset: number): RawGlyph | null {
    try {
        if (byteOffset < 0 || byteOffset >= bytes.length) {
            return null;
        }
        const bs = makeBitStream(bytes, byteOffset);
        const w = bs.getUnsigned(hdr.bitsPerCharWidth);
        const h = bs.getUnsigned(hdr.bitsPerCharHeight);
        const bbxX = bs.getSigned(hdr.bitsPerCharX);
        const bbxY = bs.getSigned(hdr.bitsPerCharY);
        const dwidth = bs.getSigned(hdr.bitsPerDeltaX);

        if (w === 0 || h === 0) {
            return {dwidth, bbxW: w, bbxH: h, bbxX, bbxY, bytes: []};
        }

        const total = w * h;
        const pixels = new Uint8Array(total);
        let idx = 0;
        let safety = 0;
        while (idx < total && safety++ < total * 8) {
            const bg = bs.getUnsigned(hdr.bitsPer0);
            const fg = bs.getUnsigned(hdr.bitsPer1);
            let cont: number;
            do {
                idx = Math.min(idx + bg, total);
                const end = Math.min(idx + fg, total);
                for (let k = idx; k < end; k++) {
                    pixels[k] = 1;
                }
                idx = end;
                if (idx >= total) {
                    break;
                }
                cont = bs.getUnsigned(1);
            } while (cont !== 0);
        }

        const bytesPerRow = Math.ceil(w / 8);
        const rowBytes: number[] = new Array(h * bytesPerRow).fill(0);
        for (let r = 0; r < h; r++) {
            for (let c = 0; c < w; c++) {
                if (pixels[r * w + c]) {
                    rowBytes[r * bytesPerRow + (c >> 3)] |= 1 << (7 - (c & 7));
                }
            }
        }
        return {dwidth, bbxW: w, bbxH: h, bbxX, bbxY, bytes: rowBytes};
    } catch {
        return null;
    }
}

/** Walk one 8-bit section: `[encoding u8][jumpSize u8][glyph bits...]` entries. */
function walkSection(
    hdr: U8G2Header,
    bytes: Uint8Array,
    sectionOffset: number,
    glyphs: Map<number, RawGlyph>,
    sectionEnd: number
): void {
    let p = sectionOffset;
    let safety = 0;
    while (p + 1 < sectionEnd && p + 1 < bytes.length && bytes[p] !== 0 && safety++ < 2000) {
        const enc = bytes[p];
        const jumpSize = bytes[p + 1];
        if (jumpSize === 0) {
            break;
        }
        const glyph = decodeU8G2Glyph(hdr, bytes, p + 2);
        if (glyph) {
            glyphs.set(enc, glyph);
        }
        p += jumpSize;
    }
}

/**
 * Walk the Unicode section. It starts with a directory of
 * `[offset u16be][lastEncoding u16be]` entries (offsets are cumulative from
 * the directory start, terminated by lastEncoding 0xFFFF); each entry points
 * at a block of `[encoding u16be][jumpSize u8][glyph bits...]` entries.
 */
function walkUnicodeSection(
    hdr: U8G2Header,
    bytes: Uint8Array,
    sectionOffset: number,
    glyphs: Map<number, RawGlyph>
): void {
    let font = sectionOffset;
    let p = sectionOffset;
    for (let i = 0; i < 1024; i++) {
        if (p + 3 >= bytes.length) {
            return;
        }
        const off = u16beAt(bytes, p);
        const lastEnc = u16beAt(bytes, p + 2);
        p += 4;
        font += off;
        if (font > bytes.length) {
            return;
        }
        let g = font;
        let safety = 0;
        while (g + 2 < bytes.length && bytes[g] + bytes[g + 1] !== 0 && safety++ < 12000) {
            const enc = u16beAt(bytes, g);
            if (enc === 0) {
                break;
            }
            const jumpSize = bytes[g + 2];
            if (jumpSize === 0) {
                break;
            }
            const glyph = decodeU8G2Glyph(hdr, bytes, g + 3);
            if (glyph) {
                glyphs.set(enc, glyph);
            }
            g += jumpSize;
        }
        if (lastEnc === 0xffff) {
            return;
        }
    }
}

function toFontGlyph(cp: number, raw: RawGlyph, points: number): FontGlyph {
    let char = '';
    try {
        char = String.fromCodePoint(cp);
    } catch {
        char = '';
    }
    return {
        code: cp,
        char,
        name: char,
        bytes: raw.bytes,
        // Lopaka bounds[1] is offset from the font size points, matching the
        // adjustment applied by the BDF parser (see bdf-parser.ts BBX handling).
        bounds: [raw.bbxX, raw.bbxY + raw.bbxH - points, raw.bbxW, raw.bbxH],
        scalableSize: [raw.dwidth, 0],
        deviceSize: [raw.dwidth, 0],
        xAdvance: raw.dwidth + 1,
    };
}

/**
 * Parse a U8g2 .c font source into a FontPack plus the declared C symbol.
 * Throws when the source holds no recognizable U8g2 font data.
 */
export function parseU8G2Font(text: string): U8G2CFontParseResult {
    const bytes = parseCFontBytes(text);
    if (bytes.length < 23) {
        throw new Error('Not a U8g2 .c font: no binary font data found');
    }

    const hdr = parseU8G2Header(bytes);
    const fontAscent = hdr.ascent;
    const fontDescent = Math.abs(hdr.descent);

    const base8Start = 23;
    const upperStart = 23 + hdr.startPosUpperA;
    const lowerStart = 23 + hdr.startPosLowerA;
    const unicodeStart = 23 + hdr.startPosUnicode;
    const hasUnicode = hdr.startPosUnicode > 0 && unicodeStart < bytes.length;
    const section8End = hasUnicode ? unicodeStart : bytes.length;

    const rawGlyphs = new Map<number, RawGlyph>();
    if (base8Start < bytes.length) {
        walkSection(hdr, bytes, base8Start, rawGlyphs, section8End);
    }
    if (upperStart < bytes.length && upperStart !== base8Start && upperStart < section8End) {
        walkSection(hdr, bytes, upperStart, rawGlyphs, section8End);
    }
    if (
        lowerStart < bytes.length &&
        lowerStart !== upperStart &&
        lowerStart !== base8Start &&
        lowerStart < section8End
    ) {
        walkSection(hdr, bytes, lowerStart, rawGlyphs, section8End);
    }
    if (hasUnicode) {
        walkUnicodeSection(hdr, bytes, unicodeStart, rawGlyphs);
    }

    if (rawGlyphs.size === 0) {
        throw new Error('Not a U8g2 .c font: no glyphs decoded');
    }

    const symbol = extractU8G2Symbol(text);
    const points = fontAscent > 0 ? fontAscent : Math.abs(toS8(bytes[10])) || 1;

    const glyphs = new Map<number, FontGlyph>();
    let maxW = 0;
    let maxH = 0;
    rawGlyphs.forEach((raw, cp) => {
        glyphs.set(cp, toFontGlyph(cp, raw, points));
        maxW = Math.max(maxW, raw.bbxW);
        maxH = Math.max(maxH, raw.bbxH);
    });

    const pack: FontPack = {
        meta: {
            version: '1',
            name: symbol ?? 'u8g2_font',
            size: {points, resolutionX: 72, resolutionY: 72},
            bounds: [0, 0, maxW, points + fontDescent],
            properties: {
                fontAscent,
                fontDescent,
                defaultChar: 32,
            },
            totalChars: glyphs.size,
        },
        glyphs,
    };

    return {pack, symbol, fontAscent, fontDescent};
}

export default parseU8G2Font;
