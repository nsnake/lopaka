import fs from 'fs';
import path from 'path';
import {beforeAll, describe, expect, it} from 'vitest';
import {layersMock} from './layers.mock';
import {U8g2Platform} from './u8g2';
import {PolygonLayer} from '../core/layers/polygon.layer';
import {CircleLayer} from '../core/layers/circle.layer';
import {TextLayer} from '../core/layers/text.layer';
import {Point} from '../core/point';
import {RectangleLayer} from '../core/layers/rectangle.layer';
import {U8G2CFont} from '../draw/fonts/u8g2c.font';

function createRect(features: TPlatformFeatures, uid: string, color: string, index: number): RectangleLayer {
    const layer = new RectangleLayer(features);
    layer.state = {t: 'rect', n: uid, c: color, f: true, i: index, p: [index * 10, 0], u: uid, s: [8, 8]};
    return layer;
}

describe('U8g2 platform', () => {
    it('generating source code: Arduino (Cpp) Progmem', () => {
        const platform = new U8g2Platform();
        platform.setTemplate('arduino');
        expect(platform.generateSourceCode(layersMock)).toMatchSnapshot();
    });
    it('generating source code: Arduino (Cpp)', () => {
        const platform = new U8g2Platform();
        platform.setTemplate('arduino');
        platform.getTemplates().arduino.settings.progmem = false;
        expect(platform.generateSourceCode(layersMock)).toMatchSnapshot();
    });
    it('generating source code: Esp-Idf (C)', () => {
        const platform = new U8g2Platform();
        platform.setTemplate('esp-idf');
        platform.getTemplates().arduino.settings = {};
        expect(platform.generateSourceCode(layersMock)).toMatchSnapshot();
    });
    it('emits setDrawColor only when the draw color changes between layers (Arduino)', () => {
        const platform = new U8g2Platform();
        platform.setTemplate('arduino');
        platform.setTemplateSetting('comments', false);
        platform.setTemplateSetting('wrap', false);
        const source = platform.generateSourceCode([
            createRect(platform.features, 'black', '#000000', 0),
            createRect(platform.features, 'white', '#ffffff', 1),
        ]);

        expect(source).toMatch(/u8g2\.setDrawColor\(0\);\s*@black;u8g2\.drawBox/);
        expect(source).toMatch(/u8g2\.setDrawColor\(1\);\s*@white;u8g2\.drawBox/);
    });
    it('emits setDrawColor only when the draw color changes between layers (ESP-IDF)', () => {
        const platform = new U8g2Platform();
        platform.setTemplate('esp-idf');
        platform.setTemplateSetting('comments', false);
        platform.setTemplateSetting('wrap', false);
        const source = platform.generateSourceCode([
            createRect(platform.features, 'black', '#000000', 0),
            createRect(platform.features, 'white', '#ffffff', 1),
        ]);

        expect(source).toMatch(/u8g2_SetDrawColor\(&u8g2, 0\);\s*@black;u8g2_DrawBox/);
        expect(source).toMatch(/u8g2_SetDrawColor\(&u8g2, 1\);\s*@white;u8g2_DrawBox/);
    });
    it('normalizes polygon helper names to valid C and C++ identifiers', () => {
        const platform = new U8g2Platform();
        const polygon = layersMock.find((layer) => layer instanceof PolygonLayer) as PolygonLayer;
        const originalName = polygon.name;
        polygon.name = 'Polygon 01-test';

        const source = platform.generateSourceCode([polygon]);
        polygon.name = originalName;

        expect(source).toContain('void draw_Polygon_01_test(void)');
        expect(source).toContain('draw_Polygon_01_test();');
    });

    it('imports a generated circle without falling through into an ellipse', () => {
        const platform = new U8g2Platform();
        const circle = layersMock.find((layer) => layer instanceof CircleLayer) as CircleLayer;
        const originalPosition = circle.position.clone();
        const originalRadius = circle.radius;
        circle.position = new Point(10, 10);
        circle.radius = 10;

        const source = platform.sourceMapParser.parse(platform.generateSourceCode([circle])).code;
        const {states, warnings} = platform.importSourceCode(source);
        circle.position = originalPosition;
        circle.radius = originalRadius;

        expect(warnings).toEqual([]);
        expect(states).toHaveLength(1);
        expect(states[0].type).toBe('circle');
        expect(states[0].position.xy).toEqual([10, 10]);
        expect(states[0].radius).toBe(10);
    });

    describe('Chinese .c font', () => {
        beforeAll(() => {
            if (typeof File !== 'undefined' && !File.prototype.text) {
                File.prototype.text = function () {
                    return new Promise((resolve) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result as string);
                        reader.readAsText(this);
                    });
                };
            }
        });

        async function createChineseTextLayer(platform: U8g2Platform): Promise<TextLayer> {
            const fixturePath = path.join(
                __dirname,
                '../draw/fonts/__fixtures__/u8g2_font_boutique_bitmap_7x7_t_chinese1.c'
            );
            const text = fs.readFileSync(fixturePath, 'utf-8');
            const file = new File([text], 'u8g2_font_boutique_bitmap_7x7_t_chinese1.c', {type: 'text/plain'});
            const font = new U8G2CFont(file, 'boutique_bitmap_7x7_t_chinese1', null);
            await font.fontReady;

            const layer = new TextLayer(platform.features);
            layer.font = font;
            layer.text = '你好';
            layer.position = new Point(3, 11);
            layer.name = 'str_chinese';
            layer.index = 0;
            (layer as any).uid = 'chinesefont1';
            return layer;
        }

        it('generates the exact font symbol without appending _tr (Arduino)', async () => {
            const platform = new U8g2Platform();
            platform.setTemplate('arduino');
            const layer = await createChineseTextLayer(platform);

            const source = platform.sourceMapParser.parse(platform.generateSourceCode([layer])).code;

            expect(source).toContain('u8g2.setFont(u8g2_font_boutique_bitmap_7x7_t_chinese1);');
            expect(source).not.toContain('chinese1_tr');
            expect(source).toContain('u8g2.drawUTF8(3, 11, "你好");');
        });

        it('generates the exact font symbol without appending _tr (ESP-IDF)', async () => {
            const platform = new U8g2Platform();
            platform.setTemplate('esp-idf');
            const layer = await createChineseTextLayer(platform);

            const source = platform.sourceMapParser.parse(platform.generateSourceCode([layer])).code;

            expect(source).toContain('u8g2_SetFont(&u8g2, u8g2_font_boutique_bitmap_7x7_t_chinese1);');
            expect(source).toContain('u8g2_DrawUTF8(&u8g2, 3, 11, "你好");');
        });

        it('round-trips a Chinese text layer through generation and import', async () => {
            const platform = new U8g2Platform();
            platform.setTemplate('arduino');
            const layer = await createChineseTextLayer(platform);

            const source = platform.sourceMapParser.parse(platform.generateSourceCode([layer])).code;
            const {states, warnings} = platform.importSourceCode(source);

            expect(warnings).toEqual([]);
            expect(states).toHaveLength(1);
            expect(states[0].type).toBe('string');
            expect(states[0].text).toBe('你好');
            expect(states[0].font).toBe('boutique_bitmap_7x7_t_chinese1');
        });

        it('reports glyphs missing from the loaded Chinese font', async () => {
            const platform = new U8g2Platform();
            const layer = await createChineseTextLayer(platform);

            expect(layer.font.missingCodePoints('你好世界')).toEqual([
                '世'.codePointAt(0),
                '界'.codePointAt(0),
            ]);
        });
    });
});
