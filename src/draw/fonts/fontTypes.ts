import adafruitFont from './binary/adafruit-5x7.bin?url';
import {FontFormat} from './font';

const bdfFiles = (import.meta as any).glob('./bdf/*.bdf');
const gfxFiles = (import.meta as any).glob('./gfx/*.h');
const ttfFiles = (import.meta as any).glob('./ttf/*.ttf');
const gfxSourcesFiles = (import.meta as any).glob('./gfx/*.h', {query: '?raw', import: 'default'});
const bdfSourcesFiles = (import.meta as any).glob('./bdf/*.bdf', {query: '?raw', import: 'default'});

export const bdfFonts = Object.keys(bdfFiles).map((path: string) => {
    const name = path.split('/').pop().replace('.bdf', '');
    return {
        name,
        title: name,
        file: bdfFiles[path],
        format: FontFormat.FORMAT_BDF,
    };
});

export const bdfSources = Object.keys(bdfSourcesFiles).map((path: string) => {
    const name = path.split('/').pop().replace('.bdf', '');
    return {
        name,
        file: bdfSourcesFiles[path],
    };
});

export const gfxFonts = Object.keys(gfxFiles).map((path: string) => {
    const name = path.split('/').pop().replace('.h', '');
    return {
        name,
        title: name,
        file: gfxFiles[path],
        format: FontFormat.FORMAT_GFX,
    };
});

export const gfxSources = Object.keys(gfxSourcesFiles).map((path: string) => {
    const name = path.split('/').pop().replace('.h', '');
    return {
        name,
        file: gfxSourcesFiles[path],
    };
});

export const ttfFonts = Object.keys(ttfFiles).map((path: string) => {
    const name = path.split('/').pop().replace('.ttf', '');
    return {
        name,
        title: name.replace(/_/g, ' '),
        file: ttfFiles[path],
        format: FontFormat.FORMAT_TTF,
        options: {
            textCharHeight: 14,
            size: 14,
        },
    };
});

/**
 * Base URL serving U8g2 .c font files, in priority order:
 * runtime config (public/config.js window.LOPAKA_CONFIG.u8g2FontBase, e.g.
 * '/fonts' when fronting the local font service) > build-time env
 * VITE_U8G2_FONT_BASE > upstream jsDelivr CDN.
 */
function resolveU8g2FontBase(): string {
    const runtimeBase = typeof window !== 'undefined' ? window.LOPAKA_CONFIG?.u8g2FontBase : undefined;
    const envBase = (import.meta as any).env?.VITE_U8G2_FONT_BASE as string | undefined;
    const base =
        runtimeBase ||
        envBase ||
        'https://cdn.jsdelivr.net/gh/olikraus/u8g2@master/tools/font/build/single_font_files';
    return String(base).replace(/\/+$/, '');
}

export const u8g2FontBase = resolveU8g2FontBase();

/** Upstream U8g2 Chinese/GB2312 font variants (exact .c symbols). */
const U8G2C_FONT_SYMBOLS = [
    'u8g2_font_boutique_bitmap_7x7_t_chinese1',
    'u8g2_font_boutique_bitmap_7x7_t_chinese2',
    'u8g2_font_boutique_bitmap_7x7_t_chinese3',
    'u8g2_font_boutique_bitmap_7x7_t_gb2312',
    'u8g2_font_boutique_bitmap_7x7_t_gb2312a',
    'u8g2_font_boutique_bitmap_7x7_t_gb2312b',
    'u8g2_font_boutique_bitmap_9x9_t_chinese1',
    'u8g2_font_boutique_bitmap_9x9_t_chinese2',
    'u8g2_font_boutique_bitmap_9x9_t_chinese3',
    'u8g2_font_boutique_bitmap_9x9_t_gb2312',
    'u8g2_font_boutique_bitmap_9x9_t_gb2312a',
    'u8g2_font_boutique_bitmap_9x9_t_gb2312b',
    'u8g2_font_boutique_bitmap_9x9_bold_t_chinese1',
    'u8g2_font_boutique_bitmap_9x9_bold_t_chinese2',
    'u8g2_font_boutique_bitmap_9x9_bold_t_chinese3',
    'u8g2_font_boutique_bitmap_9x9_bold_t_gb2312',
    'u8g2_font_boutique_bitmap_9x9_bold_t_gb2312a',
    'u8g2_font_boutique_bitmap_9x9_bold_t_gb2312b',
    'u8g2_font_unifont_t_chinese1',
    'u8g2_font_unifont_t_chinese2',
    'u8g2_font_unifont_t_chinese3',
    'u8g2_font_unifont_t_gb2312',
    'u8g2_font_unifont_t_gb2312a',
    'u8g2_font_unifont_t_gb2312b',
    'u8g2_font_wqy12_t_chinese1',
    'u8g2_font_wqy12_t_chinese2',
    'u8g2_font_wqy12_t_chinese3',
    'u8g2_font_wqy12_t_gb2312',
    'u8g2_font_wqy12_t_gb2312a',
    'u8g2_font_wqy12_t_gb2312b',
    'u8g2_font_wqy13_t_chinese1',
    'u8g2_font_wqy13_t_chinese2',
    'u8g2_font_wqy13_t_chinese3',
    'u8g2_font_wqy13_t_gb2312',
    'u8g2_font_wqy13_t_gb2312a',
    'u8g2_font_wqy13_t_gb2312b',
    'u8g2_font_wqy14_t_chinese1',
    'u8g2_font_wqy14_t_chinese2',
    'u8g2_font_wqy14_t_chinese3',
    'u8g2_font_wqy14_t_gb2312',
    'u8g2_font_wqy14_t_gb2312a',
    'u8g2_font_wqy14_t_gb2312b',
    'u8g2_font_wqy15_t_chinese1',
    'u8g2_font_wqy15_t_chinese2',
    'u8g2_font_wqy15_t_chinese3',
    'u8g2_font_wqy15_t_gb2312',
    'u8g2_font_wqy15_t_gb2312a',
    'u8g2_font_wqy15_t_gb2312b',
    'u8g2_font_wqy16_t_chinese1',
    'u8g2_font_wqy16_t_chinese2',
    'u8g2_font_wqy16_t_chinese3',
    'u8g2_font_wqy16_t_gb2312',
    'u8g2_font_wqy16_t_gb2312a',
    'u8g2_font_wqy16_t_gb2312b',
    'u8g2_font_gb16st_t_1',
    'u8g2_font_gb16st_t_2',
    'u8g2_font_gb16st_t_3',
    'u8g2_font_gb24st_t_1',
    'u8g2_font_gb24st_t_2',
    'u8g2_font_gb24st_t_3',
];

/**
 * Chinese U8g2 .c fonts, loaded lazily through the configured font base
 * (font service or CDN) when selected. The font files themselves are not
 * bundled; only this metadata is.
 */
export const u8g2cFonts: TPlatformFont[] = U8G2C_FONT_SYMBOLS.map((symbol) => {
    const name = symbol.replace(/^u8g2_font_/, '');
    return {
        name,
        title: name,
        symbol,
        file: `${u8g2FontBase}/${symbol}.c`,
        format: FontFormat.FORMAT_U8G2C,
    };
});

export const adafruitFonts = {
    adafruit: {
        name: 'adafruit',
        title: 'Adafruit 5x7',
        file: adafruitFont,
        options: {
            textCharHeight: 7,
            textCharWidth: 5,
            size: 8,
        },
        format: FontFormat.FORMAT_5x7,
    },
};
