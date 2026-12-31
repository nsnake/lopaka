import { Point } from './point';
import type { Session } from './session';

/**
 * Portable JSON envelope for a single editor page.
 * The version field allows future format changes without breaking imports.
 */
export const PAGE_DATA_FORMAT = 'lopaka-page';
export const PAGE_DATA_VERSION = 1;
export const PAGE_DATA_FILE_EXTENSION = '.lopaka.json';
export const IMPORT_ACCEPT = '.json,.c,.cpp,.ino,.txt,.xbm';

const DISPLAY_SIZE_MIN = 1;
const DISPLAY_SIZE_MAX = 4096;
const HEX_COLOR_REGEXP = /^#[0-9a-f]{6}$/i;

export type TPageData = {
    format: typeof PAGE_DATA_FORMAT;
    version: number;
    platform: string;
    display: { width: number; height: number };
    screenTitle: string;
    background?: string;
    layers: any[];
};

export type TPageTransferErrorCode = 'clipboard_unavailable' | 'clipboard_empty';

export class PageTransferError extends Error {
    constructor(public readonly code: TPageTransferErrorCode, message?: string) {
        super(message ?? code);
        this.name = 'PageTransferError';
    }
}

type ClipboardLike = {
    writeText?(text: string): Promise<void>;
    readText?(): Promise<string>;
};

export function buildPageData(session: Session): TPageData {
    const platform = session.state.platform;
    if (!platform) {
        throw new Error('No active platform');
    }
    return {
        format: PAGE_DATA_FORMAT,
        version: PAGE_DATA_VERSION,
        platform,
        display: {
            width: session.state.display.x,
            height: session.state.display.y,
        },
        screenTitle: session.state.screenTitle ?? '',
        background: session.getPlatformFeatures(platform)?.screenBgColor,
        layers: session.layersManager.layers.map((layer) => layer.state),
    };
}

export function serializePageData(session: Session): string {
    return JSON.stringify(buildPageData(session), null, 2);
}

/**
 * Parse text as a Lopaka page envelope.
 * Returns null when the text is not JSON or is not a Lopaka page (e.g. source code),
 * and throws when it claims to be Lopaka page data but is malformed.
 */
export function parsePageData(text: string): TPageData | null {
    let parsed: any;
    try {
        parsed = JSON.parse(text);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.format !== PAGE_DATA_FORMAT) {
        return null;
    }
    if (parsed.version !== PAGE_DATA_VERSION) {
        throw new Error(`Unsupported page data version: ${String(parsed.version)}`);
    }
    if (typeof parsed.platform !== 'string' || !parsed.platform) {
        throw new Error('Page data is missing a platform');
    }
    const display = parsed.display;
    if (
        !display ||
        typeof display !== 'object' ||
        !Number.isInteger(display.width) ||
        !Number.isInteger(display.height) ||
        display.width < DISPLAY_SIZE_MIN ||
        display.height < DISPLAY_SIZE_MIN ||
        display.width > DISPLAY_SIZE_MAX ||
        display.height > DISPLAY_SIZE_MAX
    ) {
        throw new Error('Page data has an invalid display size');
    }
    if (!Array.isArray(parsed.layers)) {
        throw new Error('Page data is missing layers');
    }
    if (!parsed.layers.every((layer: any) => layer && typeof layer === 'object' && typeof layer.t === 'string')) {
        throw new Error('Page data contains an invalid layer');
    }
    if (parsed.screenTitle !== undefined && typeof parsed.screenTitle !== 'string') {
        throw new Error('Page data has an invalid screen title');
    }
    if (
        parsed.background !== undefined &&
        (typeof parsed.background !== 'string' || !HEX_COLOR_REGEXP.test(parsed.background))
    ) {
        throw new Error('Page data has an invalid background color');
    }
    return {
        format: PAGE_DATA_FORMAT,
        version: PAGE_DATA_VERSION,
        platform: parsed.platform,
        display: { width: display.width, height: display.height },
        screenTitle: parsed.screenTitle ?? '',
        ...(parsed.background !== undefined ? { background: parsed.background } : {}),
        layers: parsed.layers,
    };
}

function writeStorage(key: string, value: string): void {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, value);
        }
    } catch {
        // Storage may be unavailable in private mode; the import still applies.
    }
}

export async function importPageData(session: Session, data: TPageData): Promise<void> {
    const platform = session.platforms[data.platform];
    if (!platform) {
        throw new Error(`Unsupported platform: ${data.platform}`);
    }
    if (data.background) {
        platform.features.screenBgColor = data.background;
        writeStorage(`lopaka_${data.platform}_color_bg`, data.background);
    }
    await session.preparePlatform(data.platform, false, data.layers);
    session.setScreenTitle(data.screenTitle ?? '');
    const display = new Point(data.display.width, data.display.height);
    session.setDisplay(display);
    const platformDisplays = session.getDisplays(data.platform) ?? [];
    const isCustom = !platformDisplays.some((item) => item.size.x === display.x && item.size.y === display.y);
    session.saveDisplayCustom(isCustom);
    writeStorage('lopaka_library', data.platform);
    session.virtualScreen.redraw();
    session.layersManager.update?.();
}

/**
 * Import user-provided text: Lopaka page data restores the whole page,
 * anything else goes through the platform source code parser.
 */
export async function importFromText(session: Session, text: string): Promise<'page' | 'code'> {
    const pageData = parsePageData(text);
    if (pageData) {
        await importPageData(session, pageData);
        return 'page';
    }
    await session.importCode(text, true);
    return 'code';
}

export async function exportPageDataToClipboard(
    session: Session,
    clipboard: ClipboardLike | undefined = globalThis.navigator?.clipboard
): Promise<string> {
    if (!clipboard?.writeText) {
        throw new PageTransferError('clipboard_unavailable');
    }
    const text = serializePageData(session);
    await clipboard.writeText(text);
    return text;
}

export async function importPageFromClipboard(
    session: Session,
    clipboard: ClipboardLike | undefined = globalThis.navigator?.clipboard
): Promise<'page' | 'code'> {
    if (!clipboard?.readText) {
        throw new PageTransferError('clipboard_unavailable');
    }
    const text = await clipboard.readText();
    if (!text || !text.trim()) {
        throw new PageTransferError('clipboard_empty');
    }
    return importFromText(session, text);
}

export function sanitizeExportFilename(value: string | null | undefined): string {
    return String(value ?? '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_');
}

export function buildPageExportFilename(session: Session): string {
    const base = sanitizeExportFilename(session.state.screenTitle) || 'lopaka-page';
    return `${base}${PAGE_DATA_FILE_EXTENSION}`;
}

const CODE_FILE_EXTENSIONS: Record<string, string> = {
    u8g2: 'ino',
    'tft-espi': 'ino',
    adafruit_gfx: 'ino',
    adafruit_gfx_mono: 'ino',
    arduino_gfx: 'ino',
    gxepd2: 'ino',
    inkplate: 'ino',
    lvgl: 'c',
    flipper: 'c',
    micropython: 'py',
    esphome: 'yaml',
    uint32: 'h',
    freestyle: 'txt',
};

export function getCodeFileExtension(platformId: string): string {
    return CODE_FILE_EXTENSIONS[platformId] ?? 'txt';
}

export function buildCodeExportFilename(platformId: string, screenTitle?: string): string {
    const base = sanitizeExportFilename(screenTitle) || 'lopaka';
    return `${base}.${getCodeFileExtension(platformId)}`;
}

export function buildCodeExport(session: Session): { filename: string; content: string } {
    const platform = session.state.platform;
    if (!platform) {
        throw new Error('No active platform');
    }
    return {
        filename: buildCodeExportFilename(platform, session.state.screenTitle),
        content: session.generateCode()?.code ?? '',
    };
}
