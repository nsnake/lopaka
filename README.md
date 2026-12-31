# Lopaka — Stunning graphics for embedded screens

Lopaka is an open-source graphics editor aimed at providing an interface for creating graphics for [TFT_eSPI](https://github.com/Bodmer/TFT_eSPI), [U8g2](https://github.com/olikraus/u8g2), [AdafruitGFX](https://github.com/adafruit/Adafruit-GFX-Library) and [Flipper Zero](https://flipperzero.one/). Compatible with [M5GFX](https://github.com/m5stack/M5GFX), [LovyanGFX](https://github.com/lovyan03/LovyanGFX), [Watchy](https://github.com/sqfmi/Watchy) and many others.

Draw any graphics and use generated code in your Arduino, ESP32 or STM32project!

![Lopaka Graphics Editor Screenshot](lopaka-screenshot.png)

## Table of Contents

- [Features](#features)
- [WebMCP](#webmcp)
- [Installation](#installation)
- [U8g2 .c fonts (Chinese text)](#u8g2-c-fonts-chinese-text)
- [Credits](#credits)
- [How to Contribute](#how-can-you-help)
- [Contributing Guidelines](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

## Features

[Release notes](https://github.com/sbrin/lopaka/releases)

[Keyboard shortcuts](https://github.com/sbrin/lopaka/wiki/Keyboard-shortcuts)

* pixel perfect editor
* various screen sizes
* many draw shapes and tools
* popular fonts support
* use custom images
* auto-generate XBMP graphics
* move, resize, edit elements
* generate the source code in C/C++
* FlipperZero live preview
* select zoom scale

## WebMCP

With WebMCP, you can ask a compatible AI assistant to work with your Lopaka design in plain language: it can inspect the screen and generated code, create and edit layers, arrange them, place built-in icons or images you have already imported, and adjust screen settings—while you stay in control of the result.

## AI assistant (BYOK)

The editor also ships a built-in AI panel (toolbar → **AI assistant**) that works in any modern browser, no WebMCP support needed. Describe the screen you want and a model you configure builds it by calling the same editor tools — one undo step reverts a whole request.

- Configure an OpenAI-compatible endpoint in the panel: base URL (for example `https://api.openai.com/v1`, a gateway, or a local server such as Ollama/LM Studio at `http://localhost:11434/v1`), model name, and optionally an API key. Local servers usually need no key.
- The model must support tool calling; enable **Send canvas screenshots** for vision-capable models so the assistant can look at its result.
- Your API key is stored only in the current browser's local storage and sent only to the endpoint you configured. Deployments may preset a default base URL/model via `window.LOPAKA_CONFIG.ai` in `public/config.js` (never put a key there).
- Usage costs are charged by your chosen provider to your own account.

## Supported platforms
* TFT_eSPI
* u8g2
* AdafruitGFX
* ESPHome (coming soon)
* FlipperZero
* Inkplate, Watchy


## Cloud App

We have a fork of this project deployed to CloudFlare pages:

[https://lopaka.app](https://lopaka.app)


## Installation

Lopaka is made with VueJS 3 and Vite build tool.

### Using docker-compose

```
docker-compose up --build
```

### Using pnpm (install pnpm first)

```
pnpm install
```

#### Development server
```
pnpm dev
```

#### Production build

```
pnpm build
```

## U8g2 .c fonts (Chinese text)

On the **U8g2** platform you can load an existing U8g2 binary font `.c` file —
including the Chinese/GB2312 fonts from upstream U8g2 — and use it for text
layers, with correct preview, missing-glyph reporting and generated code.

### Quick start

1. Run the development server (`pnpm dev`) and open http://localhost:25001 (use `HTTPS=true pnpm dev` for https://localhost:25001).
2. Download a font `.c` file from the upstream
   [single_font_files](https://github.com/olikraus/u8g2/tree/master/tools/font/build/single_font_files)
   directory, e.g. `u8g2_font_wqy12_t_gb2312.c` (full GB2312 set, ~6,700 Han
   glyphs) or a smaller subset such as `u8g2_font_wqy12_t_chinese2.c`.
3. Switch the platform to **U8g2**, add a text layer, open the font menu in
   the Inspector and choose **Import BDF/.c font...**. The font is loaded,
   added to the custom fonts in the menu and applied to the selected layer.
4. Type Chinese text (for example `温度 25`) in the Inspector. Characters the
   font does not contain are listed below the text input as
   `Missing glyphs: U+XXXX, ...` instead of silently disappearing — pick a
   larger font or remove those characters.
5. Generate code. Non-ASCII text is emitted with `drawUTF8` and the font is
   referenced by the exact symbol declared in the `.c` source:

   ```cpp
   u8g2.setFont(u8g2_font_wqy12_t_gb2312);
   u8g2.drawUTF8(3, 11, "温度 25");
   ```

6. To use the font on the device, download it from **Code settings → Fonts**
   (`.c` file) and add that file to your Arduino/ESP-IDF project, then
   `#include` it as with any other U8g2 font. Check the target Flash budget:
   the full GB2312 font is about 200 KB of binary data, subset fonts are far
   smaller but only cover the characters they contain.

### Font service (optional, self-hosted)

By default the catalog fonts above are fetched from the upstream CDN on
first use. If you would rather serve them yourself — only the fonts that
are actually used, retained exactly as long as you keep them — run the
bundled cache-on-miss font service:

```
pnpm font-service        # listens on http://0.0.0.0:8787
```

Then point the editor at it by editing `public/config.js` in the deployed
site (no rebuild needed):

```js
window.LOPAKA_CONFIG = {u8g2FontBase: '/fonts'};
```

With this setting the browser requests `<base>/<font symbol>.c` from the
service instead of the CDN. For local development the Vite dev server
proxies `/fonts` to the service (`U8G2_FONT_SERVICE_URL`, default
`http://127.0.0.1:8787`); for production builds, reverse-proxy the same
`/fonts` path to the service, or use an absolute HTTPS base URL.

Service behaviour:

* `GET /fonts/<symbol>.c` — serves the retained file, fetching it from the
  upstream U8g2 repository and storing it on first request
  (`X-Font-Cache: HIT|MISS`). Fonts never requested are never stored.
* `GET /fonts/index.json` — lists retained fonts (name, size, cached and
  last-access times) so you can decide what to keep.
* `DELETE /fonts/<symbol>.c` and `POST /fonts/warm` — prune or prefetch
  fonts; both require the `FONT_SERVICE_TOKEN` bearer token when one is
  configured (set it before exposing the service anywhere).

Configuration is via environment variables: `PORT`, `HOST`,
`FONT_CACHE_DIR`, `U8G2_FONT_UPSTREAM`, `FONT_SERVICE_TOKEN`,
`U8G2_FONT_TIMEOUT_MS`, `U8G2_FONT_MAX_BYTES`. Font names are strictly
validated and the upstream address is fixed in the service, so it cannot
be used as an open proxy.

### Notes and limitations

* Locally uploaded fonts are kept **for the current session only** (no
  persistence yet): after reloading the page, upload the same `.c` file
  again to restore the font; layer text and positions are kept.
* `.c` fonts only cover the Basic Multilingual Plane (U+0000–U+FFFF), like
  the U8g2 on-device format; characters outside it (emoji, CJK Ext B) are
  reported as missing.
* Re-uploading a font with the same name replaces the previous one; a font
  still used by a layer cannot be deleted from the menu.
* The font browser at `/fonts` lists the full upstream U8g2 catalog,
  served from the generated static catalog (`/u8g2-fonts/catalog.json`,
  with a manual refresh button that revalidates it against the server)
  and `/fonts/<symbol>`
  previews any font with arbitrary text, a glyph browser, local `.c`/`.bdf`
  loading and BDF/GFX export. Fonts can be sent straight into the editor
  on the U8g2 platform. Regenerate the bundled catalog and height/glyph
  indexes with `pnpm font-catalog` (add `--catalog-only` to only refresh
  the catalog file). The legacy `/font-preview.html` address redirects
  to the catalog.
* A small sample font for trying this out is included in the tests:
  `src/draw/fonts/__fixtures__/u8g2_font_boutique_bitmap_7x7_t_chinese1.c`
  (contains 你好中文， but not 世界/预览， which conveniently demonstrates
  the missing-glyph warning).

## Credits

Thanks to all the contributions from the community. Special thanks go out to:

- [deadlink](https://github.com/deadlink)
- [sbrin](https://github.com/sbrin)
- [gaai](https://github.com/Gaai)
- [alploskov](https://github.com/alploskov)
- [bjornd](https://github.com/bjornd)

And many others who've contributed in various ways.

For a full list of contributors, see the [contributors graph](https://github.com/sbrin/lopaka/graphs/contributors).


## How can you help

See the [contributing guide](CONTRIBUTING.md) for development setup, tests, and pull requests. Please also follow our [Code of Conduct](CODE_OF_CONDUCT.md).

Users feedback is the most precious thing for us. Feel free to start a [Discussion](https://github.com/sbrin/lopaka/discussions), [submit an Issue](https://github.com/sbrin/lopaka/issues), or fill in the [Feedback form](https://airtable.com/apps27BkejrUF0DWT/shryaJaGovGUA03XA).

**Like, share and subscribe is the easiest way to endorse this project.**

Follow us on [Twitter](https://twitter.com/lopaka_app) and [Instagram](https://www.instagram.com/lopaka_app/). Join our community in [Discord](https://discord.com/invite/7NhZG9AANb).

If you're embedded engineer or GUI designer or just a person who loves to make Arduino projects — [send me an email](mailto:feedback@lopaka.app) and share all your thougts. I need to know what my audience pain points are to make Lopaka better.

## We are looking for a sponsor

See [GitHub sponsorship options](https://github.com/sponsors/sbrin) ❤️

Feel free to contact us [info@lopaka.app](mailto:info@lopaka.app) ❤️
