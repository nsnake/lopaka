<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import LanguageSelect from '/src/components/fui/LanguageSelect.vue';
import ShortcutsPanel from '/src/components/fui/inspector/ShortcutsPanel.vue';
import Icon from '/src/components/layout/Icon.vue';
import { downloadAsFile, logEvent, readTextFileAsync } from '/src/utils';
import {
    IMPORT_ACCEPT,
    PageTransferError,
    buildPageExportFilename,
    exportPageDataToClipboard,
    importFromText,
    importPageFromClipboard,
    serializePageData,
} from '/src/core/page-transfer';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

// Load the editor session only when a menu action needs it so the font
// browser route stays independent from the editor bundle.
async function getSession() {
    const { useSession } = await import('/src/core/session');
    return useSession();
}

const menuRef = ref<HTMLElement | null>(null);
const importFileInput = ref<HTMLInputElement | null>(null);
const menuOpen = ref(false);
const helpOpen = ref(false);
const openSubmenu = ref<'export' | 'import' | null>(null);
const notice = ref<{ type: 'info' | 'error'; message: string } | null>(null);
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function showNotice(type: 'info' | 'error', message: string) {
    notice.value = { type, message };
    if (noticeTimer) {
        clearTimeout(noticeTimer);
    }
    noticeTimer = setTimeout(() => {
        notice.value = null;
        noticeTimer = null;
    }, 3000);
}

function closeMenu() {
    menuOpen.value = false;
    openSubmenu.value = null;
}

function onDocumentPointerDown(event: PointerEvent) {
    if (!menuOpen.value) {
        return;
    }
    const target = event.target as Node | null;
    if (menuRef.value && target && !menuRef.value.contains(target)) {
        closeMenu();
    }
}

function onDocumentKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape') {
        return;
    }
    if (helpOpen.value) {
        helpOpen.value = false;
    } else if (menuOpen.value) {
        closeMenu();
    }
}

onMounted(() => {
    document.addEventListener('pointerdown', onDocumentPointerDown);
    document.addEventListener('keydown', onDocumentKeyDown);
});

onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onDocumentPointerDown);
    document.removeEventListener('keydown', onDocumentKeyDown);
    if (noticeTimer) {
        clearTimeout(noticeTimer);
    }
});

function onEditorMenuClick() {
    const wasOpen = menuOpen.value;
    if (route.name !== 'editor') {
        router.push({ name: 'editor' });
    }
    menuOpen.value = !wasOpen;
    openSubmenu.value = null;
}

function showSubmenu(name: 'export' | 'import') {
    openSubmenu.value = name;
}

function errorMessage(error: unknown): string {
    if (error instanceof PageTransferError) {
        if (error.code === 'clipboard_unavailable') {
            return t('editorMenu.clipboardUnavailable');
        }
        if (error.code === 'clipboard_empty') {
            return t('editorMenu.clipboardEmpty');
        }
    }
    return String((error as Error)?.message ?? error);
}

async function exportPageToFile() {
    closeMenu();
    try {
        const session = await getSession();
        const content = serializePageData(session);
        const filename = buildPageExportFilename(session);
        downloadAsFile(filename, new Blob([content], { type: 'application/json;charset=utf-8' }), 'blob');
        showNotice('info', t('editorMenu.exportedPageToFile'));
        logEvent('menu_export_page_file');
    } catch (error) {
        showNotice('error', t('editorMenu.exportFailed', { error: errorMessage(error) }));
    }
}

async function exportPageToClipboard() {
    closeMenu();
    try {
        const session = await getSession();
        await exportPageDataToClipboard(session);
        showNotice('info', t('editorMenu.exportedPageToClipboard'));
        logEvent('menu_export_page_clipboard');
    } catch (error) {
        showNotice('error', t('editorMenu.exportFailed', { error: errorMessage(error) }));
    }
}

function openImportFilePicker() {
    closeMenu();
    importFileInput.value?.click();
}

async function onImportFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
        return;
    }
    try {
        const text = await readTextFileAsync(file);
        const session = await getSession();
        await importFromText(session, text);
        showNotice('info', t('editorMenu.importedFromFile'));
        logEvent('menu_import_file');
    } catch (error) {
        showNotice('error', t('editorMenu.importFailed', { error: errorMessage(error) }));
    } finally {
        input.value = '';
    }
}

async function importFromClipboard() {
    closeMenu();
    try {
        const session = await getSession();
        await importPageFromClipboard(session);
        showNotice('info', t('editorMenu.importedFromClipboard'));
        logEvent('menu_import_clipboard');
    } catch (error) {
        showNotice('error', t('editorMenu.importFailed', { error: errorMessage(error) }));
    }
}

async function openCodePanel() {
    closeMenu();
    const session = await getSession();
    session.state.codePanelOpen = true;
    if (route.name !== 'editor') {
        router.push({ name: 'editor' });
    }
    logEvent('menu_open_code');
}

function openHelp() {
    closeMenu();
    helpOpen.value = true;
    logEvent('menu_open_help');
}
</script>

<template>
    <header class="app-topnav navbar bg-neutral border-b border-secondary min-h-12 px-3 py-1 z-40">
        <div class="navbar-start min-w-0">
            <span class="font-mono font-bold text-primary px-2 select-none">lopaka</span>
            <ul class="menu menu-horizontal px-1 gap-1">
                <li
                    ref="menuRef"
                    class="relative"
                >
                    <button
                        type="button"
                        class="app-topnav__menu-trigger"
                        :class="{ 'app-topnav__menu-trigger--active': route.name === 'editor' }"
                        aria-haspopup="true"
                        :aria-expanded="menuOpen"
                        @click="onEditorMenuClick"
                    >
                        {{ $t('nav.editor') }}
                        <Icon
                            type="collapse"
                            xs
                        />
                    </button>
                    <ul
                        v-if="menuOpen"
                        class="app-topnav__dropdown menu w-48 rounded-md border border-secondary bg-base-200 p-1 shadow-lg"
                        role="menu"
                    >
                        <li
                            class="relative"
                            @mouseenter="openSubmenu = 'export'"
                            @mouseleave="openSubmenu = null"
                        >
                            <button
                                type="button"
                                role="menuitem"
                                class="flex items-center justify-between"
                                :aria-expanded="openSubmenu === 'export'"
                                @click="showSubmenu('export')"
                            >
                                {{ $t('editorMenu.export') }}
                                <Icon
                                    type="expand"
                                    xs
                                />
                            </button>
                            <ul
                                v-if="openSubmenu === 'export'"
                                class="app-topnav__submenu menu w-44 rounded-md border border-secondary bg-base-200 p-1 shadow-lg"
                                role="menu"
                            >
                                <li>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        @click="exportPageToFile"
                                    >
                                        {{ $t('editorMenu.exportToFile') }}
                                    </button>
                                </li>
                                <li>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        @click="exportPageToClipboard"
                                    >
                                        {{ $t('editorMenu.exportToClipboard') }}
                                    </button>
                                </li>
                            </ul>
                        </li>
                        <li
                            class="relative"
                            @mouseenter="openSubmenu = 'import'"
                            @mouseleave="openSubmenu = null"
                        >
                            <button
                                type="button"
                                role="menuitem"
                                class="flex items-center justify-between"
                                :aria-expanded="openSubmenu === 'import'"
                                @click="showSubmenu('import')"
                            >
                                {{ $t('editorMenu.import') }}
                                <Icon
                                    type="expand"
                                    xs
                                />
                            </button>
                            <ul
                                v-if="openSubmenu === 'import'"
                                class="app-topnav__submenu menu w-44 rounded-md border border-secondary bg-base-200 p-1 shadow-lg"
                                role="menu"
                            >
                                <li>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        @click="openImportFilePicker"
                                    >
                                        {{ $t('editorMenu.importFromFile') }}
                                    </button>
                                </li>
                                <li>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        @click="importFromClipboard"
                                    >
                                        {{ $t('editorMenu.importFromClipboard') }}
                                    </button>
                                </li>
                            </ul>
                        </li>
                        <li>
                            <button
                                type="button"
                                role="menuitem"
                                @click="openCodePanel"
                            >
                                {{ $t('editorMenu.code') }}
                            </button>
                        </li>
                        <li>
                            <button
                                type="button"
                                role="menuitem"
                                @click="openHelp"
                            >
                                {{ $t('editorMenu.help') }}
                            </button>
                        </li>
                    </ul>
                </li>
                <li>
                    <RouterLink :to="{name: 'font-catalog'}">
                        {{ $t('nav.fonts') }}
                    </RouterLink>
                </li>
            </ul>
        </div>
        <div class="navbar-end">
            <LanguageSelect></LanguageSelect>
        </div>
        <input
            ref="importFileInput"
            type="file"
            class="hidden"
            :accept="IMPORT_ACCEPT"
            @change="onImportFileChange"
        />
        <div
            v-if="notice"
            class="toast toast-top toast-center z-50"
        >
            <div
                class="alert"
                :class="notice.type === 'error' ? 'alert-error' : 'alert-success'"
            >
                <span>{{ notice.message }}</span>
            </div>
        </div>
        <div
            v-if="helpOpen"
            class="app-topnav__help-overlay"
            role="dialog"
            aria-modal="true"
            @click.self="helpOpen = false"
        >
            <div class="app-topnav__help-dialog rounded-md border border-secondary bg-base-200 p-4 shadow-lg">
                <button
                    type="button"
                    class="app-topnav__help-close"
                    :title="$t('editorMenu.closeHelp')"
                    :aria-label="$t('editorMenu.closeHelp')"
                    @click="helpOpen = false"
                >
                    <Icon
                        type="x"
                        sm
                    />
                </button>
                <ShortcutsPanel />
            </div>
        </div>
    </header>
</template>

<style lang="css" scoped>
.app-topnav :deep(.router-link-active) {
    background-color: #ff8200;
    color: #1c0e02;
    font-weight: 700;
}

.app-topnav__menu-trigger {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    cursor: pointer;
}

.app-topnav__menu-trigger--active {
    background-color: #ff8200;
    color: #1c0e02;
    font-weight: 700;
}

.app-topnav__dropdown,
.app-topnav__submenu {
    position: absolute;
    margin: 0;
    padding: 0.25rem;
}

.app-topnav__dropdown::before,
.app-topnav__submenu::before {
    display: none;
}

.app-topnav__dropdown {
    left: 0;
    top: 100%;
    z-index: 60;
    margin-top: 4px;
}

.app-topnav__submenu {
    left: 100%;
    top: 0;
    z-index: 61;
}

.app-topnav__dropdown li > button:hover,
.app-topnav__submenu li > button:hover {
    background-color: rgba(255, 255, 255, 0.08);
}

.app-topnav__help-overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.6);
}

.app-topnav__help-dialog {
    position: relative;
    width: min(420px, 90vw);
    max-height: 80vh;
    overflow-y: auto;
}

.app-topnav__help-close {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 9999px;
    cursor: pointer;
}

.app-topnav__help-close:hover {
    background-color: rgba(255, 255, 255, 0.08);
}
</style>
