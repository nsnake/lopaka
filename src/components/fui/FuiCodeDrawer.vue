<script
    lang="ts"
    setup
>
import { computed, onBeforeUnmount, onMounted, ref, toRefs } from 'vue';
import { useSession } from '../../core/session';
import { downloadAsFile, logEvent } from '../../utils';
import Button from '/src/components/layout/Button.vue';
import Icon from '/src/components/layout/Icon.vue';
import ImportFile from '/src/components/fui/ImportFile.vue';
import FuiCode from '/src/components/fui/FuiCode.vue';
import FuiCodeSettings from '/src/components/fui/FuiCodeSettings.vue';
import { Uint32RawPlatform } from '/src/platforms/uint32-raw';
import { FreestylePlatform } from '/src/platforms/freestyle';
import { buildCodeExport } from '/src/core/page-transfer';

defineProps<{
    readonly?: boolean;
}>();

const emit = defineEmits(['close', 'copied', 'exported']);

const session = useSession();
const { platform, immidiateUpdates } = toRefs(session.state);

const isPlatformWithParser = computed(() => session.platforms[platform.value].hasParser());
const showCodeSettings = computed(
    () => platform.value !== Uint32RawPlatform.id && platform.value !== FreestylePlatform.id
);

const HEIGHT_STORAGE_KEY = 'lopaka_code_panel_height';
const MIN_HEIGHT = 200;
const DEFAULT_HEIGHT = 300;

function maxHeight() {
    return Math.max(MIN_HEIGHT, Math.floor(window.innerHeight * 0.7));
}

function clampHeight(value: number) {
    return Math.min(Math.max(value, MIN_HEIGHT), maxHeight());
}

const panelHeight = ref(clampHeight(Number(localStorage.getItem(HEIGHT_STORAGE_KEY)) || DEFAULT_HEIGHT));

let resizeStartY = 0;
let resizeStartHeight = 0;
let resizing = false;

function onResizeStart(event: PointerEvent) {
    resizing = true;
    resizeStartY = event.clientY;
    resizeStartHeight = panelHeight.value;
    document.addEventListener('pointermove', onResizeMove);
    document.addEventListener('pointerup', onResizeEnd);
    event.preventDefault();
}

function onResizeMove(event: PointerEvent) {
    if (!resizing) {
        return;
    }
    const next = resizeStartHeight + (resizeStartY - event.clientY);
    panelHeight.value = clampHeight(next);
}

function onResizeEnd() {
    if (!resizing) {
        return;
    }
    resizing = false;
    document.removeEventListener('pointermove', onResizeMove);
    document.removeEventListener('pointerup', onResizeEnd);
    localStorage.setItem(HEIGHT_STORAGE_KEY, String(panelHeight.value));
}

const settingsOpen = ref(false);
const settingsRef = ref<HTMLElement | null>(null);

function onDocumentPointerDown(event: PointerEvent) {
    if (!settingsOpen.value) {
        return;
    }
    const target = event.target as Node | null;
    if (settingsRef.value && target && !settingsRef.value.contains(target)) {
        settingsOpen.value = false;
    }
}

onMounted(() => {
    document.addEventListener('pointerdown', onDocumentPointerDown);
});

onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onDocumentPointerDown);
    document.removeEventListener('pointermove', onResizeMove);
    document.removeEventListener('pointerup', onResizeEnd);
});

function copyCode() {
    navigator.clipboard.writeText(session.generateCode().code).then(() => {
        emit('copied');
    });
    logEvent('button_copy');
}

function exportCodeToFile() {
    try {
        const { filename, content } = buildCodeExport(session);
        downloadAsFile(filename, new Blob([content], { type: 'text/plain;charset=utf-8' }), 'blob');
        emit('exported');
        logEvent('button_export_code_file');
    } catch (error) {
        session.state.warnings = [...session.state.warnings, String(error?.message ?? error)];
    }
}
</script>
<template>
    <div
        class="fui-code-drawer"
        :style="{ height: `${panelHeight}px` }"
    >
        <div
            class="fui-code-drawer__resize"
            @pointerdown="onResizeStart"
        ></div>
        <div class="fui-code-drawer__header flex items-center justify-between gap-2 px-2 py-1 border-b border-secondary">
            <div class="text-sm font-bold truncate">{{ $t('editor.exportCode') }}</div>
            <div class="flex items-center gap-2">
                <div
                    v-if="!readonly && isPlatformWithParser"
                    class="tooltip tooltip-bottom no-animation"
                    :data-tip="$t('editor.importCodeTip')"
                >
                    <ImportFile
                        type="code"
                        title=""
                    >
                        <div class="rounded-full bg-secondary w-7 h-7 flex items-center justify-center">
                            <Icon
                                type="download"
                                sm
                                pointer
                            />
                        </div>
                    </ImportFile>
                </div>
                <Button
                    success
                    filled
                    :title="$t('editor.copySourceCodeTip')"
                    @click="copyCode"
                >
                    <Icon
                        type="clipboard"
                        sm
                        pointer
                    />
                    {{ $t('editor.copy') }}
                </Button>
                <Button
                    success
                    filled
                    :title="$t('editor.exportCodeFileTip')"
                    @click="exportCodeToFile"
                >
                    <Icon
                        type="download-tray"
                        sm
                        pointer
                    />
                    {{ $t('editor.exportCodeFile') }}
                </Button>
                <div
                    v-if="showCodeSettings"
                    ref="settingsRef"
                    class="relative"
                >
                    <div
                        class="tooltip tooltip-bottom no-animation"
                        :data-tip="$t('editor.codeSettingsTip')"
                    >
                        <button
                            class="fui-code-drawer__icon-btn"
                            type="button"
                            tabindex="-1"
                            @click="settingsOpen = !settingsOpen"
                        >
                            <Icon
                                type="cog"
                                sm
                            />
                        </button>
                    </div>
                    <div
                        v-if="settingsOpen"
                        class="fui-code-drawer__settings absolute right-0 bottom-full mb-2 w-64 max-h-[55vh] overflow-y-auto rounded-md border border-secondary bg-base-200 p-3 shadow-lg z-50"
                    >
                        <FuiCodeSettings :updates="immidiateUpdates" />
                    </div>
                </div>
                <div
                    class="tooltip tooltip-bottom no-animation"
                    :data-tip="$t('editor.closeCodePanelTip')"
                >
                    <button
                        class="fui-code-drawer__icon-btn"
                        type="button"
                        tabindex="-1"
                        @click="emit('close')"
                    >
                        <Icon
                            type="x"
                            sm
                        />
                    </button>
                </div>
            </div>
        </div>
        <div class="fui-code-drawer__body flex-1 min-h-0">
            <FuiCode :readonly="readonly" />
        </div>
    </div>
</template>
<style lang="css" scoped>
.fui-code-drawer {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.fui-code-drawer__resize {
    position: absolute;
    top: -4px;
    left: 0;
    right: 0;
    height: 8px;
    cursor: ns-resize;
    z-index: 20;
}

.fui-code-drawer__icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 9999px;
    border: none;
    background: #222;
    color: var(--primary-color);
    cursor: pointer;
}

.fui-code-drawer__icon-btn:hover {
    background: #333;
}

.fui-code-drawer__body {
    position: relative;
}
</style>
