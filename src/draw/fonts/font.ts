import {Point} from '../../core/point';
import {DrawContext} from '../draw-context';

export enum FontFormat {
    FORMAT_5x7 = 0,
    FORMAT_BDF = 1,
    FORMAT_TTF = 2,
    FORMAT_GFX = 3,
    FORMAT_U8G2C = 4,
}

export abstract class Font {
    fontReady: Promise<void>;
    protected fontLoaded: boolean = false;
    public title: string;
    /** Exact C symbol of the font (for U8g2 .c fonts), used in generated code. */
    public symbol?: string;

    constructor(
        protected source: TFontSource,
        public name: string,
        public format: FontFormat,
        protected options?: TFontSizes
    ) {
        this.title = name
            .split('#')
            .pop()
            .replace(/^[a-f0-9-]+\/[a-zA-Z0-9]+_/, '');
        this.fontReady = new Promise((resolve, reject) => {
            this.loadFont()
                .then(() => {
                    resolve();
                    this.fontLoaded = true;
                })
                .catch((e) => {
                    reject(e);
                });
        });
    }

    /**
     * Code points in `text` that this font cannot render, or null when the
     * font format does not support coverage checks.
     */
    missingCodePoints(text: string): number[] | null {
        return null;
    }

    abstract loadFont(): Promise<void>;
    abstract drawText(
        dc: DrawContext,
        text: string,
        position: Point,
        scaleFactor: number,
        baseline?: CanvasTextBaseline
    ): void;
    abstract getSize(dc: DrawContext, text: string, scaleFactor?: number): Point;
}
