<script
    setup
    lang="ts"
>
import { computed, onBeforeUnmount, onMounted, ref, ShallowRef, toRefs, watch } from 'vue';
import { Project, ProjectScreen } from '/src/types';
import Button from '/src/components/layout/Button.vue';
import FuiCanvas from '/src/components/fui/FuiCanvas.vue';
import FuiCodeDrawer from '/src/components/fui/FuiCodeDrawer.vue';
import FuiAiPanel from '/src/components/fui/FuiAiPanel.vue';
import Inspector from '/src/components/fui/inspector/Inspector.vue';
import FuiSelectDisplay from '/src/components/fui/FuiSelectDisplay/FuiSelectDisplay.vue';
import FuiSelectPlatform from '/src/components/fui/FuiSelectPlatform.vue';
import { useI18n } from 'vue-i18n';
import FuiTools from '/src/components/fui/FuiTools.vue';
import PaintBrushColorInput from './PaintBrushColorInput.vue';
import PaintColorModeToggle from './PaintColorModeToggle.vue';
import FuiSelectColors from './FuiSelectColors.vue';
import ImportImageWizard from './importImage/ImportImageWizard.vue';
import { initPlatformCodeSettings } from '/src/components/fui/code-settings';

import { Point } from '/src/core/point';
import { saveLayers, useSession } from '/src/core/session';
import { FlipperRPC } from '/src/flipper-rpc';
import { FlipperPlatform } from '/src/platforms/flipper';
import { logEvent } from '/src/utils';
import { PaintLayer } from '/src/core/layers/paint.layer';
import { U8g2Platform } from '/src/platforms/u8g2';
import { addCustomImage } from '/src/core/session';
import { createScreenAutosave } from '/src/core/screen-autosave';

const props = defineProps<{
    project: Project | null;
    screen: ProjectScreen | null | undefined;
    readonly?: boolean;
    isScreenNotFound: boolean;
    isScreenLoaded: boolean;
}>();

const emit = defineEmits(['openPresenter', 'setInfoMessage', 'setErrorMessage']);

const session = useSession();
const { t } = useI18n();
const { virtualScreen, state } = session;
const { platform, warnings, codePanelOpen } = toRefs(state);
const { immidiateUpdates } = toRefs(session.state);
const flipper: ShallowRef<FlipperRPC> = ref(null);
const uploading = ref(false);
const aiPanelOpen = ref(false);

// The bottom drawer hosts one panel at a time (code or AI) to avoid overlapping grid areas.
// codePanelOpen lives in session state (shared with the top-nav editor menu).
function toggleAiPanel() {
    aiPanelOpen.value = !aiPanelOpen.value;
    if (aiPanelOpen.value) codePanelOpen.value = false;
}
const { activeTool } = toRefs(session.editor.state);

// Apply saved template and code settings before any code is generated.
function initCodeSettingsForPlatform(platformId: string | null) {
    if (!platformId) {
        return;
    }
    const targetPlatform = session.platforms[platformId];
    if (targetPlatform) {
        initPlatformCodeSettings(platformId, targetPlatform);
    }
}
initCodeSettingsForPlatform(platform.value);
watch(platform, (val) => initCodeSettingsForPlatform(val));

const isFlipper = computed(() => platform.value === FlipperPlatform.id);
const isSerialSupported = computed(() => window.navigator.serial !== undefined);
const flipperPreviewBtnText = computed(() =>
    flipper.value ? t('editor.flipperDisconnect') : t('editor.flipperLiveView')
);
const platformFeatures = computed(() => session.getPlatformFeatures(platform.value));
const isPlatformColored = computed(() => Boolean(platformFeatures.value?.hasRGBSupport));
// Respect monochrome support flag for platforms that disable it.
const supportsMonochrome = computed(() => platformFeatures.value?.hasMonochromeSupport ?? true);
const isPaintToolActive = computed(() => activeTool.value?.getName() === 'paint');
const supportsRgbBrushes = computed(() => {
    const features = platformFeatures.value;
    return Boolean(features?.hasRGBSupport);
});
// Hide the color mode toggle when monochrome isn't supported.
const showColorModeToggle = computed(
    () => activeTool.value?.getName() === 'paint' && isPlatformColored.value && supportsMonochrome.value
);
const shouldShowBrushControls = computed(() => {
    if (!supportsRgbBrushes.value) {
        return false;
    }
    return isPaintToolActive.value && session.state.paintColorMode === 'rgb';
});
// Keep autosave tied to the screen id captured at edit time.
const screenAutosave = createScreenAutosave(1000);

watch(immidiateUpdates, (newValue, oldValue) => {
    // Capture the current id so delayed writes cannot target another screen.
    const capturedScreenId = props.screen.id;
    // Capture layers immediately so delayed tasks do not read another screen state later.
    const capturedLayers = session.layersManager.layers.map((layer) => layer.state);
    // Capture preview immediately so delayed updates keep the right thumbnail.
    const capturedPreview = session.virtualScreen.canvas.toDataURL();
    // Debounce autosave while preserving the captured screen id.
    screenAutosave.schedule({
        screenId: capturedScreenId,
        run: (screenId) => {
            // Keep Flipper preview behavior unchanged for autosave events.
            if (flipper.value) {
                sendFlipperImage();
            }
            // Persist the captured snapshot for the exact screen that changed.
            saveLayers(screenId, { layers: capturedLayers, imagePreview: capturedPreview });
            // Refresh only the matching screen thumbnail with the captured preview.
            updateScreenPreview(screenId, capturedPreview);
        },
    });
});
watch(
    () => props.screen?.id,
    (newScreenId, previousScreenId) => {
        // Flush pending autosave before switching context to another screen.
        if (previousScreenId && previousScreenId !== newScreenId) {
            screenAutosave.flush();
        }
    }
);

watch(warnings, () => {
    setWarnings(session.state.warnings);
});

onMounted(() => {
    navigator.serial?.addEventListener('disconnect', flipperDisconnect);
});

onBeforeUnmount(() => {
    // Flush pending autosave so recent edits are not dropped on navigation.
    screenAutosave.flush();
    navigator.serial?.removeEventListener('disconnect', flipperDisconnect);
    handleWizardClose();
});

// Handle wizard save from session
async function handleWizardSave(processedImagesArr) {
    try {
        for (const [name, width, height, image, colorMode] of processedImagesArr) {
            addCustomImage(name, width, height, image, false, undefined, colorMode);
            handleIconSelect({
                name, width, height, icon: image, colorMode
            })
        }
        session.closeImageWizard();
    } catch (error) {
        console.error('Error saving images:', error);
        session.closeImageWizard();
    }
}

function handleWizardClose() {
    session.closeImageWizard();
}

function handleIconSelect(data) {
    session.layersManager.clearSelection();
    const newLayer = new PaintLayer(session.getPlatformFeatures(), session.createRenderer(), data.colorMode);
    newLayer.name = data.name;
    newLayer.size = new Point(data.width, data.height);
    session.layersManager.selectLayer(newLayer);
    data.icon.dataset.name ||= data.name;
    data.icon.dataset.colorMode ||= data.colorMode;
    data.icon.dataset.w ||= `${data.width}`;
    data.icon.dataset.h ||= `${data.height}`;
    newLayer.modifiers.icon.setValue(data.icon);
    const display = session.state.display;
    newLayer.position = new Point(
        Math.floor(display.x / 2 - data.width / 2),
        Math.floor(display.y / 2 - data.height / 2)
    );
    newLayer.updateBounds();
    newLayer.stopEdit();
    session.addLayer(newLayer);
    virtualScreen.redraw();
    session.editor.setTool(null);
    session.closeImageWizard();
}

async function toggleFlipperPreview() {
    if (flipper.value) {
        logEvent('button_flipper', 'disconnect');
        flipperDisconnect();
    } else {
        logEvent('button_flipper', 'connect');
        const flipperRPC = new FlipperRPC();
        const isConnected = await flipperRPC.connect();
        if (isConnected) {
            flipper.value = flipperRPC;
            if (immidiateUpdates.value) {
                sendFlipperImage();
            }
        }
    }
}

function flipperDisconnect() {
    flipper.value.disconnect();
    flipper.value = null;
}

function sendFlipperImage() {
    flipper.value.sendImage(virtualScreen.canvasContext.getImageData(0, 0, 128, 64));
}

function updateScreenPreview(screen_id, imagePreview) {
    if (!props.project.screens) return;
    props.project.screens = props.project.screens.map((item) => {
        if (item && item?.id === screen_id) {
            item.img_preview = imagePreview;
        }
        return item;
    });
}

function onCodeCopied() {
    emit('setInfoMessage', t('editor.copiedToClipboard'));
}

function onCodeExported() {
    emit('setInfoMessage', t('editor.codeExportedToFile'));
}

function setWarnings(warnings) {
    warnings.forEach((warning, idx) => {
        setTimeout(() => warnings.shift(), 3000 * (1 + idx));
    });
}

function onMouseClick() {
    session.layersManager.clearSelection();
    session.virtualScreen.redraw();
}
</script>

<template>
    <!-- Image Wizard Modal -->
    <ImportImageWizard
        v-if="session.state.imageWizard.isOpen"
        @onClose="handleWizardClose"
        @onSave="handleWizardSave"
        @onIconSelect="handleIconSelect"
    />

    <div class="toast toast-top toast-center z-50">
        <div
            class="alert alert-info"
            v-if="uploading"
        >
            <span>{{ $t('editor.uploadingImages') }}</span>
            <div class="loading"></div>
        </div>
        <slot name="messages"></slot>
        <template v-if="warnings.length">
            <div
                v-for="(warningMessage, idx) in warnings"
                class="alert alert-warning"
                :key="idx"
            >
                <span>{{ warningMessage }}</span>
            </div>
        </template>
    </div>
    <div
        class="fui-editor flex-grow border-t border-secondary"
        v-if="platform || isScreenNotFound"
    >
        <div class="fui-editor__tools border-r border-secondary">
            <FuiTools v-if="!readonly"></FuiTools>
        </div>
        <div class="fui-editor__left border-r border-secondary">
            <slot name="left"></slot>
        </div>
        <div class="fui-editor__top pb-1">
            <slot name="title"></slot>
            <div class="flex flex-row text-sm mb-2 justify-center">
                <FuiSelectPlatform></FuiSelectPlatform>
                <FuiSelectDisplay></FuiSelectDisplay>
                <FuiSelectColors
                    v-if="platform !== U8g2Platform.id && platform !== FlipperPlatform.id"
                    :key="platform"
                ></FuiSelectColors>
            </div>
            <div
                class="font-sans flex flex-row gap-4 justify-between items-center"
                v-if="isScreenLoaded && !isScreenNotFound"
            >
                <div class="w-1/6 text-center">
                    <Button
                        v-if="isFlipper && isSerialSupported"
                        @click="toggleFlipperPreview"
                        :title="$t('editor.flipperPreviewTip')"
                    >
                        {{ flipperPreviewBtnText }}
                    </Button>
                </div>
                <div class="flex flex-1 items-center justify-center gap-4">
                    <PaintColorModeToggle v-if="!readonly && showColorModeToggle" />
                    <PaintBrushColorInput v-if="!readonly && shouldShowBrushControls" />
                </div>
                <div class="flex items-center gap-2">
                    <Button
                        v-if="!readonly"
                        secondary
                        filled
                        :active="aiPanelOpen"
                        :title="$t('ai.openTip')"
                        @click="toggleAiPanel"
                    >
                        <Icon
                            type="ai"
                            sm
                        />
                        {{ $t('ai.title') }}
                    </Button>
                </div>
            </div>
            <div
                v-if="!isScreenLoaded && !isScreenNotFound"
                class="mx-auto py-48 text-center"
            >
                <span class="loading loading-spinner text-primary loading-lg"></span>
            </div>
            <div
                v-if="isScreenNotFound"
                class="mx-auto py-48 text-center"
            >
                <span class="text-xl">{{ $t('editor.screenNotFound') }}</span>
            </div>
        </div>
        <template v-if="isScreenLoaded && !isScreenNotFound">
            <div class="fui-editor__main">
                <div
                    class="fui-editor__canvas rounded-md"
                    @click.self="onMouseClick"
                >
                    <FuiCanvas :readonly="readonly" />
                </div>
            </div>
            <div class="fui-editor__main-right pl-2 border-l border-secondary">
                <Inspector
                    :readonly="readonly"
                    :project="project"
                    :screen="screen"
                />
            </div>
            <div
                v-if="codePanelOpen"
                class="fui-editor__bottom border-t border-secondary pt-1"
            >
                <FuiCodeDrawer
                    :readonly="readonly"
                    @close="codePanelOpen = false"
                    @copied="onCodeCopied"
                    @exported="onCodeExported"
                />
            </div>
            <div
                v-if="aiPanelOpen"
                class="fui-editor__bottom border-t border-secondary pt-1"
            >
                <FuiAiPanel
                    :readonly="readonly"
                    @close="aiPanelOpen = false"
                />
            </div>
        </template>
    </div>
</template>
<style lang="css">
.fui-editor {
    display: grid;
    margin: 0 auto;
    grid-template-columns: 48px 200px minmax(0, 1fr) 220px;
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-column-gap: 8px;
    grid-row-gap: 8px;
    width: 100%;
    height: 100%;
    min-height: 0;
}

.fui-editor__tools {
    grid-area: 1 / 1 / 4 / 2;
    min-height: 0;
}

.fui-editor__left {
    grid-area: 1 / 2 / 4 / 3;
    min-height: 0;
    max-height: 100%;
    overflow: hidden;
}

.fui-editor__top {
    grid-area: 1 / 3 / 2 / 4;
    position: relative;
    z-index: 30;
}

.fui-editor__main {
    grid-area: 2 / 3 / 3 / 4;
    min-height: 0;
    max-height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.fui-editor__main-right {
    grid-area: 1 / 4 / 3 / 5;
    min-height: 0;
    overflow-y: auto;
}

.fui-editor__bottom {
    margin: 0 auto;
    grid-area: 3 / 3 / 4 / 5;
    width: 100%;
    min-height: 0;
}

.fui-editor__canvas {
    height: 100%;
    max-height: 100%;
    flex-shrink: 1;
    overflow: hidden;
    position: relative;
}
</style>
