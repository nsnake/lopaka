import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Point } from './point';
import type { Session } from './session';
import {
    PAGE_DATA_FILE_EXTENSION,
    PAGE_DATA_FORMAT,
    PAGE_DATA_VERSION,
    PageTransferError,
    buildCodeExport,
    buildCodeExportFilename,
    buildPageData,
    buildPageExportFilename,
    exportPageDataToClipboard,
    getCodeFileExtension,
    importFromText,
    importPageData,
    importPageFromClipboard,
    parsePageData,
    serializePageData,
} from './page-transfer';

function createSession() {
    const calls = {
        preparePlatform: [] as { name: string; isLogged: boolean; layers: any[] }[],
        importCode: [] as { text: string; append: boolean }[],
    };
    const platforms = {
        u8g2: { features: { screenBgColor: '#000000' } },
        lvgl: { features: { screenBgColor: '#ffffff' } },
    };
    const layers = [
        { state: { t: 'rect', u: 'layer-1', p: [1, 2], s: [10, 20] } },
        { state: { t: 'string', u: 'layer-2', d: 'Hi', f: '4x6' } },
    ];
    const session = {
        state: {
            platform: 'u8g2',
            display: new Point(128, 64),
            screenTitle: 'Main Screen',
            codePanelOpen: false,
            warnings: [],
        },
        platforms,
        layersManager: {
            layers,
            update: vi.fn(),
        },
        virtualScreen: {
            redraw: vi.fn(),
        },
        getPlatformFeatures(platform: string = session.state.platform) {
            return platforms[platform]?.features;
        },
        getDisplays(platform: string = session.state.platform) {
            return platform === 'u8g2'
                ? [
                      { title: '128x64', size: new Point(128, 64) },
                      { title: '128x32', size: new Point(128, 32) },
                  ]
                : [{ title: '240x240', size: new Point(240, 240) }];
        },
        async preparePlatform(name: string, isLogged = false, states?: any[]) {
            calls.preparePlatform.push({ name, isLogged: Boolean(isLogged), layers: states });
            session.state.platform = name;
        },
        setScreenTitle(title: string) {
            session.state.screenTitle = title;
        },
        setDisplay(display: Point) {
            session.state.display = display;
        },
        saveDisplayCustom: vi.fn(),
        generateCode() {
            return { code: '// generated code', map: {} };
        },
        async importCode(text: string, append = false) {
            calls.importCode.push({ text, append });
        },
    } as unknown as Session;
    return { session, calls, platforms, layers };
}

describe('page data export', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('captures platform, display, title, background, and layers of the current page', () => {
        const { session, layers } = createSession();

        const data = buildPageData(session);

        expect(data).toEqual({
            format: PAGE_DATA_FORMAT,
            version: PAGE_DATA_VERSION,
            platform: 'u8g2',
            display: { width: 128, height: 64 },
            screenTitle: 'Main Screen',
            background: '#000000',
            layers: layers.map((layer) => layer.state),
        });
    });

    it('rejects exporting when no platform is active', () => {
        const { session } = createSession();
        session.state.platform = null;

        expect(() => buildPageData(session)).toThrow('No active platform');
    });

    it('round-trips through the serialized JSON envelope', () => {
        const { session } = createSession();

        const text = serializePageData(session);
        const parsed = parsePageData(text);

        expect(JSON.parse(text)).toMatchObject({
            format: PAGE_DATA_FORMAT,
            version: PAGE_DATA_VERSION,
        });
        expect(parsed).toEqual(buildPageData(session));
    });

    it('returns null for text that is not a Lopaka page', () => {
        expect(parsePageData('')).toBeNull();
        expect(parsePageData('#include <Arduino.h>\nvoid draw() {}')).toBeNull();
        expect(parsePageData('{"hello": "world"}')).toBeNull();
        expect(parsePageData('[1, 2, 3]')).toBeNull();
    });

    it('rejects malformed Lopaka page payloads with a clear error', () => {
        const valid = { format: PAGE_DATA_FORMAT, version: PAGE_DATA_VERSION, platform: 'u8g2', display: { width: 128, height: 64 }, layers: [] };
        const cases: any[] = [
            { ...valid, version: 99 },
            { ...valid, platform: '' },
            { ...valid, display: { width: 0, height: 64 } },
            { ...valid, display: { width: 100.5, height: 64 } },
            { ...valid, display: { width: 5000, height: 64 } },
            { ...valid, display: null },
            { ...valid, layers: null },
            { ...valid, layers: [{ name: 'missing type' }] },
            { ...valid, background: 'red' },
            { ...valid, screenTitle: 123 },
        ];

        for (const payload of cases) {
            expect(() => parsePageData(JSON.stringify(payload))).toThrow();
        }
    });

    it('exports the current page to the clipboard as the same JSON envelope', async () => {
        const { session } = createSession();
        const writeText = vi.fn().mockResolvedValue(undefined);

        const text = await exportPageDataToClipboard(session, { writeText });

        expect(writeText).toHaveBeenCalledWith(serializePageData(session));
        expect(text).toBe(serializePageData(session));
    });

    it('reports when the clipboard is unavailable', async () => {
        const { session } = createSession();

        await expect(exportPageDataToClipboard(session, {})).rejects.toMatchObject({
            code: 'clipboard_unavailable',
            name: 'PageTransferError',
        });
    });
});

describe('page data import', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('restores platform, background, title, display, and layers from page data', async () => {
        const { session, calls, platforms } = createSession();
        const page = {
            format: PAGE_DATA_FORMAT,
            version: PAGE_DATA_VERSION,
            platform: 'lvgl',
            display: { width: 300, height: 200 },
            screenTitle: 'Dashboard',
            background: '#123456',
            layers: [{ t: 'circle', u: 'c1', p: [5, 5], r: 4 }],
        };

        await importPageData(session, page as any);

        expect(calls.preparePlatform).toEqual([
            { name: 'lvgl', isLogged: false, layers: page.layers },
        ]);
        expect(platforms.lvgl.features.screenBgColor).toBe('#123456');
        expect(localStorage.getItem('lopaka_lvgl_color_bg')).toBe('#123456');
        expect(localStorage.getItem('lopaka_library')).toBe('lvgl');
        expect(session.state.platform).toBe('lvgl');
        expect(session.state.screenTitle).toBe('Dashboard');
        expect(session.state.display.x).toBe(300);
        expect(session.state.display.y).toBe(200);
        expect(session.saveDisplayCustom).toHaveBeenCalledWith(true);
        expect(session.virtualScreen.redraw).toHaveBeenCalled();
        expect(session.layersManager.update).toHaveBeenCalled();
    });

    it('marks preset displays as non-custom on import', async () => {
        const { session } = createSession();
        const page = {
            format: PAGE_DATA_FORMAT,
            version: PAGE_DATA_VERSION,
            platform: 'u8g2',
            display: { width: 128, height: 64 },
            screenTitle: '',
            layers: [],
        };

        await importPageData(session, page as any);

        expect(session.saveDisplayCustom).toHaveBeenCalledWith(false);
    });

    it('rejects page data targeting an unknown platform', async () => {
        const { session, calls } = createSession();
        const page = {
            format: PAGE_DATA_FORMAT,
            version: PAGE_DATA_VERSION,
            platform: 'missing-platform',
            display: { width: 128, height: 64 },
            screenTitle: '',
            layers: [],
        };

        await expect(importPageData(session, page as any)).rejects.toThrow('Unsupported platform');
        expect(calls.preparePlatform).toEqual([]);
    });

    it('imports page data from text and falls back to source code import', async () => {
        const { session, calls } = createSession();
        const pageText = serializePageData(session);

        const pageResult = await importFromText(session, pageText);
        expect(pageResult).toBe('page');
        expect(calls.preparePlatform).toHaveLength(1);
        expect(calls.importCode).toHaveLength(0);

        const codeResult = await importFromText(session, 'void draw() {}');
        expect(codeResult).toBe('code');
        expect(calls.importCode).toEqual([{ text: 'void draw() {}', append: true }]);
    });

    it('does not fall back to source code parsing for malformed page data', async () => {
        const { session, calls } = createSession();
        const malformed = JSON.stringify({
            format: PAGE_DATA_FORMAT,
            version: PAGE_DATA_VERSION,
            platform: 'u8g2',
            display: { width: 128, height: 64 },
            layers: 'nope',
        });

        await expect(importFromText(session, malformed)).rejects.toThrow('Page data is missing layers');
        expect(calls.importCode).toHaveLength(0);
    });

    it('imports page data from the clipboard', async () => {
        const { session, calls } = createSession();
        const pageText = serializePageData(session);
        const readText = vi.fn().mockResolvedValue(pageText);

        const result = await importPageFromClipboard(session, { readText });

        expect(result).toBe('page');
        expect(calls.preparePlatform).toHaveLength(1);
        expect(calls.importCode).toHaveLength(0);
    });

    it('imports source code from the clipboard through the code importer', async () => {
        const { session, calls } = createSession();

        const result = await importPageFromClipboard(session, {
            readText: vi.fn().mockResolvedValue('void draw() {}'),
        });

        expect(result).toBe('code');
        expect(calls.importCode).toEqual([{ text: 'void draw() {}', append: true }]);
    });

    it('reports unavailable or empty clipboard imports', async () => {
        const { session } = createSession();

        await expect(importPageFromClipboard(session, {})).rejects.toBeInstanceOf(PageTransferError);
        await expect(
            importPageFromClipboard(session, { readText: vi.fn().mockResolvedValue('   ') })
        ).rejects.toMatchObject({ code: 'clipboard_empty' });
    });
});

describe('export filenames', () => {
    it('builds a portable JSON filename from the page title', () => {
        const { session } = createSession();

        expect(buildPageExportFilename(session)).toBe(`Main Screen${PAGE_DATA_FILE_EXTENSION}`);
        session.state.screenTitle = 'bad/name: here';
        expect(buildPageExportFilename(session)).toBe(`bad_name_ here${PAGE_DATA_FILE_EXTENSION}`);
        session.state.screenTitle = '';
        expect(buildPageExportFilename(session)).toBe(`lopaka-page${PAGE_DATA_FILE_EXTENSION}`);
    });

    it('maps platforms to appropriate code file extensions', () => {
        expect(getCodeFileExtension('u8g2')).toBe('ino');
        expect(getCodeFileExtension('lvgl')).toBe('c');
        expect(getCodeFileExtension('micropython')).toBe('py');
        expect(getCodeFileExtension('esphome')).toBe('yaml');
        expect(getCodeFileExtension('unknown')).toBe('txt');
    });

    it('builds code export filenames from the screen title', () => {
        expect(buildCodeExportFilename('u8g2', 'My Screen')).toBe('My Screen.ino');
        expect(buildCodeExportFilename('lvgl', 'a/b:c')).toBe('a_b_c.c');
        expect(buildCodeExportFilename('u8g2', '')).toBe('lopaka.ino');
    });

    it('collects generated source code and filename for the code panel export', () => {
        const { session } = createSession();

        expect(buildCodeExport(session)).toEqual({
            filename: 'Main Screen.ino',
            content: '// generated code',
        });
    });
});
