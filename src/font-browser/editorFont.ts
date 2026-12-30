import {FontFormat} from '../draw/fonts/font';

/** Editor deep-link handoff: `/?font=u8g2_font_...&text=...`. */
export function isValidFontSymbol(value: unknown): value is string {
    return typeof value === 'string' && /^u8g2_font_[A-Za-z0-9_]+$/.test(value);
}

/**
 * Build the platform-font entry the editor registers for a catalog font so
 * it appears in the U8g2 font list and generates the exact C symbol.
 */
export function buildEditorFontEntry(symbol: string, fontBase: string): TPlatformFont {
    const name = symbol.replace(/^u8g2_font_/, '');
    return {
        name,
        title: name,
        symbol,
        file: `${fontBase.replace(/\/+$/, '')}/${symbol}.c`,
        format: FontFormat.FORMAT_U8G2C,
    };
}

/** Default text placed on screen when a deep link carries no text. */
export const EDITOR_HANDOFF_DEFAULT_TEXT = '你好中文预览';
