<script
    lang="ts"
    setup
>
import { onMounted, ref, toRefs } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { addCustomFont, useSession } from '/src/core/session';
import FuiEditor from '/src/components/fui/FuiEditor.vue';
import { Project, ProjectScreen } from '/src/types';
import FuiLayers from './fui/layers/FuiLayers.vue';
import { loadFont } from '/src/draw/fonts';
import { u8g2FontBase } from '/src/draw/fonts/fontTypes';
import { TextLayer } from '/src/core/layers/text.layer';
import { Point } from '/src/core/point';
import { U8g2Platform } from '/src/platforms/u8g2';
import { buildEditorFontEntry, EDITOR_HANDOFF_DEFAULT_TEXT, isValidFontSymbol } from '/src/font-browser/editorFont';
import { translate } from '/src/core/i18n';

const session = useSession();
const { setIsPublic } = session;
const currenProject = ref({} as Project);
const currentScreen = ref({} as ProjectScreen);
const isScreenLoaded = ref(false);
const isScreenNotFound = ref(false);
const infoMessage = ref();
const errorMessage = ref();

const emit = defineEmits(['showModal']);

onMounted(async () => {
    session.state.customImages = [];
    session.state.customFonts = [];
    isScreenLoaded.value = false;
    isScreenLoaded.value = true;
    currenProject.value = {
        id: 0,
        title: '',
        screens: [{ id: 0 }],
        platform: session.state.platform,
        screen_x: session.state.display.x,
        screen_y: session.state.display.y,
        private: true,
    };
    await session.initSandbox();
    isScreenLoaded.value = true;
    setIsPublic(false);
    await applyFontDeepLink();
});

/**
 * Font-browser handoff: `/?font=u8g2_font_...&text=...` registers the
 * catalog font on the U8g2 platform and places a text layer using it.
 * The query is consumed so a refresh does not add the layer again.
 */
async function applyFontDeepLink() {
    const route = useRoute();
    const router = useRouter();
    const symbol = route.query.font;
    if (!isValidFontSymbol(symbol)) return;
    const text =
        typeof route.query.text === 'string' && route.query.text ? route.query.text : EDITOR_HANDOFF_DEFAULT_TEXT;
    try {
        if (session.state.platform !== U8g2Platform.id) {
            await session.preparePlatform(U8g2Platform.id);
        }
        const entry = buildEditorFontEntry(symbol, u8g2FontBase);
        const registered = await addCustomFont({ filename: `${symbol}.c`, url: entry.file });
        const font = await loadFont(registered);
        const features = session.getPlatformFeatures();
        const layer = new TextLayer(features, session.createRenderer(), font as any, U8g2Platform.id);
        layer.text = text;
        layer.name = 'font_preview_text';
        const size = font.getSize(null, text);
        const display = session.state.display;
        layer.position = new Point(
            Math.max(0, Math.floor(display.x / 2 - size.x / 2)),
            Math.max(size.y, Math.floor(display.y / 2 + size.y / 2))
        );
        layer.updateBounds();
        layer.stopEdit();
        session.addLayer(layer);
        session.layersManager.selectLayer(layer);
        session.virtualScreen.redraw();
        setInfoMessage(translate('fontBrowser.sentToEditor', {symbol}));
    } catch (e) {
        setErrorMessage(translate('fontBrowser.editorFontError', {symbol, error: e?.message ?? e}));
    } finally {
        await router.replace({ query: {} });
    }
}

function setInfoMessage(msg) {
    infoMessage.value = msg;
    setTimeout(() => {
        infoMessage.value = null;
    }, 3000);
}
function setErrorMessage(msg) {
    errorMessage.value = msg;
    setTimeout(() => {
        errorMessage.value = null;
    }, 4000);
}
</script>

<template>
    <div class="flex flex-col flex-grow">
        <FuiEditor
            :project="currenProject"
            :screen="currentScreen"
            :isScreenLoaded="isScreenLoaded"
            :isScreenNotFound="isScreenNotFound"
            @setErrorMessage="setErrorMessage"
            @setInfoMessage="setInfoMessage"
        >
            <template #messages>
                <div
                    class="alert alert-warning"
                    v-if="errorMessage"
                >
                    <span>{{ errorMessage }}</span>
                </div>
                <div
                    class="alert alert-success"
                    v-if="infoMessage"
                >
                    <span>{{ infoMessage }}</span>
                </div>
            </template>
            <template #left>
                <FuiLayers></FuiLayers>
            </template>
            <template #title></template>
        </FuiEditor>
    </div>
    <datalist id="presetColors">
        <!-- 32 colors -->
        <!-- Grayscale -->
        <option>#FFFFFF</option>
        <option>#EEEEEE</option>
        <option>#BDBDBD</option>
        <option>#757575</option>
        <option>#424242</option>
        <option>#000000</option>

        <!-- Material UI Colors -->
        <option :label="$t('colors.red')">#F44336</option>
        <option :label="$t('colors.pink')">#E91E63</option>
        <option :label="$t('colors.purple')">#9C27B0</option>
        <option :label="$t('colors.deepPurple')">#673AB7</option>
        <option :label="$t('colors.indigo')">#3F51B5</option>
        <option :label="$t('colors.blue')">#2196F3</option>
        <option :label="$t('colors.lightBlue')">#03A9F4</option>
        <option :label="$t('colors.cyan')">#00BCD4</option>
        <option :label="$t('colors.teal')">#009688</option>
        <option :label="$t('colors.green')">#4CAF50</option>
        <option :label="$t('colors.lightGreen')">#8BC34A</option>
        <option :label="$t('colors.lime')">#CDDC39</option>
        <option :label="$t('colors.yellow')">#FFEB3B</option>
        <option :label="$t('colors.amber')">#FFC107</option>
        <option :label="$t('colors.orange')">#FF8200</option>
        <option :label="$t('colors.deepOrange')">#FF5722</option>
        <option :label="$t('colors.brown')">#795548</option>
        <option :label="$t('colors.blueGrey')">#607D8B</option>
    </datalist>
</template>
<style lang="css">
body {
    visibility: visible !important;
}

.pixelated {
    image-rendering: pixelated;
}
</style>