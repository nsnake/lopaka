import basicSsl from '@vitejs/plugin-basic-ssl';
import vue from '@vitejs/plugin-vue';
import {resolve} from 'path';
import {defineConfig} from 'vite';
import iconsPackPlugin from './vite-plugins/icons-pack';
import bdfFormatPlugin from './vite-plugins/bdf-format';
import gfxFormatPlugin from './vite-plugins/gfx-format';
import pugTemplatePlugin from './vite-plugins/pug-template';
import svgComponentPlugin from './vite-plugins/svg-component';

// Dev server protocol: HTTP by default. Set HTTPS=true (or HTTPS=1) to
// serve HTTPS with a local self-signed certificate (plugin-basic-ssl),
// e.g. when a secure context is needed on a non-localhost address.
const useHttps = ['true', '1'].includes((process.env.HTTPS || '').toLowerCase());

export default defineConfig({
    base: '/',
    plugins: [
        vue(),
        ...(useHttps ? [basicSsl()] : []),
        iconsPackPlugin,
        bdfFormatPlugin,
        gfxFormatPlugin,
        pugTemplatePlugin,
        svgComponentPlugin,
    ],
    esbuild: {
        keepNames: true,
    },
    css: {
        preprocessorOptions: {
            less: {
                javascriptEnabled: true,
                math: 'always',
            },
        },
    },
    build: {
        assetsInlineLimit: 0,
        sourcemap: true,
        rollupOptions: {
            treeshake: true,
            input: {
                app: resolve(__dirname, 'index.html'),
            },
        },
    },
    define: {
        LOCAL_MODE: !!process.env.LOCAL_MODE,
    },
    server: {
        https: useHttps,
        port: 25001,
        host: '::',
        // Dev access to the local U8g2 font service (tools/font-service):
        // with u8g2FontBase '/fonts' in public/config.js, catalog fonts are
        // served same-origin through this proxy instead of hitting the CDN.
        // The regex limits the proxy to font files and the service index so
        // the SPA's own /fonts and /fonts/<symbol> routes are not proxied.
        proxy: {
            '^/fonts/(index\\.json|[^/]+\\.c)$': {
                target: process.env.U8G2_FONT_SERVICE_URL || 'http://127.0.0.1:8787',
                changeOrigin: true,
            },
        },
    },
});
