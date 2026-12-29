import {BDFFont} from './bdf.font';
import {FontFormat} from './font';
import {parseU8G2Font} from './u8g2c-parser';

/**
 * Font backed by a U8g2 binary .c font source. Parsing converts the exact
 * device font variant (including its Unicode/Chinese glyphs) into a FontPack,
 * so all BDF rendering and measurement behaviour applies unchanged.
 */
export class U8G2CFont extends BDFFont {
    constructor(
        protected source: TFontSource,
        public name: string,
        protected options: TFontSizes
    ) {
        super(source, name, options, FontFormat.FORMAT_U8G2C);
    }

    async loadFont(): Promise<void> {
        const applySource = (text: string) => {
            const result = parseU8G2Font(text);
            this.fontData = result.pack;
            this.symbol = result.symbol ?? undefined;
        };

        if (this.source instanceof File) {
            return this.source.text().then(applySource);
        } else if (typeof this.source === 'string') {
            return fetch(this.source)
                .then((res) => res.text())
                .then(applySource);
        } else if (this.source instanceof Function) {
            return this.source().then((data: {default: any}) => {
                if (typeof data.default === 'string') {
                    applySource(data.default);
                } else {
                    this.fontData = data.default;
                }
            });
        } else if (typeof this.source === 'object') {
            this.fontData = this.source;
        }
    }
}
