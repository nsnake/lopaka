import {createRouter, createWebHistory} from 'vue-router';

/**
 * History-mode routes. The editor is the root page; the U8g2 font browser
 * lives under /fonts. Route components are lazy so visiting a font page
 * does not load the editor/session bundle and vice versa.
 */
export const router = createRouter({
    history: createWebHistory(),
    routes: [
        {
            path: '/',
            name: 'editor',
            component: () => import('./components/EditorPage.vue'),
        },
        {
            path: '/fonts',
            name: 'font-catalog',
            component: () => import('./font-browser/FontCatalogPage.vue'),
        },
        {
            // Local-file preview (no catalog symbol); static segment wins
            // over the :symbol parameter below.
            path: '/fonts/local',
            name: 'font-preview-local',
            component: () => import('./font-browser/FontPreviewPage.vue'),
            props: {symbol: 'local'},
        },
        {
            path: '/fonts/:symbol',
            name: 'font-preview',
            component: () => import('./font-browser/FontPreviewPage.vue'),
            props: true,
        },
        {
            // Legacy standalone preview page address.
            path: '/font-preview.html',
            redirect: {name: 'font-catalog'},
        },
        {
            path: '/:pathMatch(.*)*',
            redirect: {name: 'editor'},
        },
    ],
});
