<script lang="ts" setup>
import {computed, onMounted, ref, watch} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {useI18n} from 'vue-i18n';
import {loadFont} from '/src/draw/fonts';
import {BDFFont} from '/src/draw/fonts/bdf.font';
import {U8G2CFont} from '/src/draw/fonts/u8g2c.font';
import {DrawContext} from '/src/draw/draw-context';
import {Point} from '/src/core/point';
import {encodeBDF} from '/src/draw/fonts/bdf-parser';
import {createGFXFont} from 'truetype2gfx';
import {
    cpToChar,
    cpToHex,
    fontSourceUrl,
    groupCodePointsByBlock,
    parseFontName,
    previewStats,
    U8G2CatalogFont,
    wikiUrlForFont,
} from './catalog';
import {loadCatalog} from './data';
import {buildEditorFontEntry, isValidFontSymbol} from './editorFont';
import {u8g2FontBase} from '/src/draw/fonts/fontTypes';

const props = defineProps<{symbol: string}>();

const UI_STATE_KEY = 'lopaka_font_preview_ui_v1';
const GLYPH_RENDER_CAP = 256;

const route = useRoute();
const router = useRouter();
const {t, locale} = useI18n();

interface PreviewUiState {
    text: string;
    width: number;
    height: number;
    scale: number;
}

function clampDimension(value: unknown, fallback: number): number {
    const n = typeof value === 'string' ? parseInt(value, 10) : (value as number);
    return Number.isFinite(n) ? Math.min(1024, Math.max(8, Math.round(n))) : fallback;
}

function readStoredUiState(): Partial<PreviewUiState> {
    try {
        return JSON.parse(localStorage.getItem(UI_STATE_KEY) ?? '{}');
    } catch {
        return {};
    }
}

function initialUiState(): PreviewUiState {
    const stored = readStoredUiState();
    const q = route.query;
    const scaleRaw = typeof q.scale === 'string' ? parseInt(q.scale, 10) : stored.scale;
    return {
        text: typeof q.text === 'string' && q.text ? q.text : stored.text ?? 'Hello, World! 你好中文预览',
        width: clampDimension(q.w ?? stored.width, 128),
        height: clampDimension(q.h ?? stored.height, 64),
        scale: [1, 2, 3, 4].includes(scaleRaw as number) ? (scaleRaw as number) : 2,
    };
}

const initial = initialUiState();
const text = ref(initial.text);
const canvasW = ref(initial.width);
const canvasH = ref(initial.height);
const scale = ref(initial.scale);
const showBounds = ref(false);

const isLocalRoute = computed(() => props.symbol === 'local');
const font = ref<any>(null);
const catalogEntry = ref<U8G2CatalogFont | null>(null);
const loading = ref(false);
const loadError = ref<string | null>(null);
const copied = ref(false);
const expandedBlocks = ref<Set<string>>(new Set());
const canvasRef = ref<HTMLCanvasElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

let loadSeq = 0;
let drawTimer: ReturnType<typeof setTimeout> | null = null;
let queryTimer: ReturnType<typeof setTimeout> | null = null;

const displaySymbol = computed(() => font.value?.symbol ?? (isLocalRoute.value ? font.value?.name : props.symbol));
const fontHeight = computed(() => {
    if (catalogEntry.value && catalogEntry.value.height > 0) return catalogEntry.value.height;
    const propsMeta = font.value?.fontData?.meta?.properties;
    if (propsMeta && (propsMeta.fontAscent ?? 0) > 0) {
        return propsMeta.fontAscent + (propsMeta.fontDescent ?? 0);
    }
    return 0;
});

const stats = computed(() => {
    if (!font.value?.fontData?.glyphs) return null;
    return previewStats(text.value, font.value.fontData.glyphs);
});

const glyphGroups = computed(() => {
    const glyphs: Map<number, unknown> | undefined = font.value?.fontData?.glyphs;
    if (!glyphs) return [];
    const cps = [...glyphs.keys()]
        .filter((cp) => cp >= 0x20 && cp !== 0x7f)
        .sort((a, b) => a - b);
    return groupCodePointsByBlock(cps);
});

const totalGlyphCount = computed(() => font.value?.fontData?.glyphs?.size ?? 0);

function blockLabel(block: {en: string; zh: string}): string {
    return locale.value.startsWith('zh') ? block.zh : block.en;
}

function visibleGlyphs(blockId: string, codePoints: number[]): number[] {
    return expandedBlocks.value.has(blockId) ? codePoints : codePoints.slice(0, GLYPH_RENDER_CAP);
}

function toggleBlock(blockId: string) {
    const next = new Set(expandedBlocks.value);
    if (next.has(blockId)) next.delete(blockId);
    else next.add(blockId);
    expandedBlocks.value = next;
}

function insertGlyph(cp: number) {
    text.value += cpToChar(cp);
}

async function resolveCatalogEntry(symbol: string) {
    catalogEntry.value = parseFontName(symbol);
    try {
        const {fonts} = await loadCatalog();
        const found = fonts.find((f) => f.name === symbol);
        if (found) catalogEntry.value = found;
    } catch {
        // Keep the synthesized entry; links fall back to group URLs.
    }
}

async function loadCatalogFont(symbol: string) {
    const seq = ++loadSeq;
    loading.value = true;
    loadError.value = null;
    font.value = null;
    void resolveCatalogEntry(symbol);
    try {
        const loaded = await loadFont(buildEditorFontEntry(symbol, u8g2FontBase) as any);
        if (seq !== loadSeq) return;
        font.value = loaded;
    } catch (e) {
        if (seq !== loadSeq) return;
        loadError.value = e instanceof Error ? e.message : String(e);
    } finally {
        if (seq === loadSeq) loading.value = false;
    }
}

async function loadLocalFile(file: File) {
    const seq = ++loadSeq;
    loading.value = true;
    loadError.value = null;
    font.value = null;
    catalogEntry.value = null;
    try {
        let loaded: any;
        if (file.name.toLowerCase().endsWith('.c')) {
            loaded = new U8G2CFont(file, file.name, null);
        } else {
            loaded = new BDFFont(file, file.name, null);
        }
        await loaded.fontReady;
        if (seq !== loadSeq) return;
        font.value = loaded;
        const symbol: string | undefined = loaded.symbol;
        catalogEntry.value = symbol ? parseFontName(symbol) : null;
    } catch (e) {
        if (seq !== loadSeq) return;
        loadError.value = e instanceof Error ? e.message : String(e);
    } finally {
        if (seq === loadSeq) loading.value = false;
    }
}

async function onLocalFileChange() {
    const file = fileInput.value?.files?.[0];
    if (file) await loadLocalFile(file);
}

function drawPreview() {
    const canvas = canvasRef.value;
    const loaded = font.value;
    if (!canvas || !loaded?.fontData) return;
    const w = clampDimension(canvasW.value, 128);
    const h = clampDimension(canvasH.value, 64);
    const s = scale.value;

    const logical = new OffscreenCanvas(w, h);
    const dc = new DrawContext(logical);
    dc.ctx.fillStyle = '#ffffff';
    dc.ctx.fillRect(0, 0, w, h);

    const points = loaded.fontData.meta?.size?.points ?? 8;
    let baseline = Math.round(h / 2 + points / 2);
    if (text.value) {
        dc.ctx.fillStyle = '#000000';
        const size = loaded.getSize(null, text.value);
        const x = Math.round((w - size.x) / 2);
        baseline = Math.round((h - size.y) / 2) + points;
        loaded.drawText(dc, text.value, new Point(x, baseline), 1);
    }
    if (showBounds.value) {
        dc.ctx.fillStyle = '#00e700';
        dc.ctx.fillRect(0, baseline - points, w, 1);
        dc.ctx.fillStyle = '#ff3535';
        dc.ctx.fillRect(0, baseline, w, 1);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(logical, 0, 0, w, h, 0, 0, w * s, h * s);
}

function scheduleDraw() {
    if (drawTimer) clearTimeout(drawTimer);
    drawTimer = setTimeout(drawPreview, 150);
}

function persistUiState() {
    const state: PreviewUiState = {
        text: text.value,
        width: canvasW.value,
        height: canvasH.value,
        scale: scale.value,
    };
    try {
        localStorage.setItem(UI_STATE_KEY, JSON.stringify(state));
    } catch {
        // Storage unavailable; URL parameters still carry the state.
    }
    if (queryTimer) clearTimeout(queryTimer);
    queryTimer = setTimeout(() => {
        const query: Record<string, string> = {};
        if (text.value) query.text = text.value;
        query.w = String(clampDimension(canvasW.value, 128));
        query.h = String(clampDimension(canvasH.value, 64));
        query.scale = String(scale.value);
        const current = Object.fromEntries(
            Object.entries(route.query).filter(([, v]) => typeof v === 'string')
        ) as Record<string, string>;
        if (JSON.stringify(current) !== JSON.stringify(query)) {
            void router.replace({query});
        }
    }, 350);
}

watch([text, canvasW, canvasH, scale, showBounds, font], () => {
    scheduleDraw();
    persistUiState();
});

watch(
    () => props.symbol,
    (symbol) => {
        expandedBlocks.value = new Set();
        if (symbol === 'local') {
            loadSeq++;
            font.value = null;
            catalogEntry.value = null;
            loading.value = false;
        } else if (isValidFontSymbol(symbol)) {
            void loadCatalogFont(symbol);
        } else {
            loadSeq++;
            font.value = null;
            loadError.value = `Invalid font symbol: ${symbol}`;
        }
    },
    {immediate: true}
);

async function copySymbol() {
    const value = displaySymbol.value;
    if (!value) return;
    try {
        await navigator.clipboard.writeText(value);
    } catch {
        const ta = document.createElement('textarea');
        ta.value = value;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
    }
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
}

function downloadFile(filename: string, content: string) {
    const blob = new Blob([content], {type: 'text/plain'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

function exportBdf() {
    if (!font.value?.fontData) return;
    downloadFile(`${displaySymbol.value}.bdf`, encodeBDF(font.value.fontData));
}

function exportGfx() {
    if (!font.value?.fontData) return;
    const gfx = createGFXFont(font.value.fontData);
    downloadFile(`${displaySymbol.value}.h`, gfx.content);
}
</script>

<template>
    <div class="w-full max-w-[1600px] mx-auto p-4 flex flex-col gap-4 flex-grow min-h-0">
        <div class="flex flex-wrap items-center gap-3">
            <RouterLink class="btn btn-sm btn-outline" :to="{name: 'font-catalog'}">
                ← {{ $t('fontBrowser.backToCatalog') }}
            </RouterLink>
            <h2 class="font-mono font-bold text-primary break-all">{{ displaySymbol ?? symbol }}</h2>
            <span v-if="fontHeight > 0" class="badge badge-outline">
                {{ $t('fontBrowser.fontHeight') }}: {{ fontHeight }}px
            </span>
            <span v-if="totalGlyphCount" class="badge badge-outline">
                {{ $t('fontBrowser.glyphCount', {count: totalGlyphCount}) }}
            </span>
            <span class="ml-auto flex flex-wrap gap-2">
                <label class="btn btn-sm btn-outline">
                    {{ $t('fontBrowser.localFont') }}
                    <input
                        ref="fileInput"
                        type="file"
                        accept=".c,.bdf"
                        class="hidden"
                        @change="onLocalFileChange"
                    />
                </label>
                <template v-if="!isLocalRoute && isValidFontSymbol(symbol)">
                    <a
                        v-if="catalogEntry"
                        class="btn btn-sm btn-outline"
                        :href="wikiUrlForFont(catalogEntry)"
                        target="_blank"
                        rel="noopener"
                    >
                        {{ $t('fontBrowser.wikiPage') }} ↗
                    </a>
                    <a
                        class="btn btn-sm btn-outline"
                        :href="fontSourceUrl(symbol)"
                        target="_blank"
                        rel="noopener"
                    >
                        {{ $t('fontBrowser.sourceCode') }} ↗
                    </a>
                    <button class="btn btn-sm btn-outline" @click="copySymbol">
                        {{ copied ? $t('fontBrowser.symbolCopied') : $t('fontBrowser.copySymbol') }}
                    </button>
                    <RouterLink
                        class="btn btn-sm btn-primary"
                        :to="{name: 'editor', query: {font: symbol, text: text || undefined}}"
                    >
                        {{ $t('fontBrowser.useInEditor') }}
                    </RouterLink>
                </template>
                <template v-if="font">
                    <button class="btn btn-sm btn-outline" @click="exportBdf">
                        {{ $t('fontBrowser.exportBdf') }}
                    </button>
                    <button class="btn btn-sm btn-outline" @click="exportGfx">
                        {{ $t('fontBrowser.exportGfx') }}
                    </button>
                </template>
            </span>
        </div>

        <div class="flex flex-wrap items-center gap-3">
            <input
                type="text"
                class="input input-bordered input-sm flex-1 min-w-48"
                v-model="text"
                :placeholder="$t('fontBrowser.previewText')"
                spellcheck="false"
            />
            <label class="flex items-center gap-1 text-sm">
                {{ $t('fontBrowser.canvasWidth') }}
                <input type="number" min="8" max="1024" class="input input-bordered input-sm w-20" v-model.number="canvasW" />
            </label>
            <label class="flex items-center gap-1 text-sm">
                {{ $t('fontBrowser.canvasHeight') }}
                <input type="number" min="8" max="1024" class="input input-bordered input-sm w-20" v-model.number="canvasH" />
            </label>
            <label class="flex items-center gap-1 text-sm">
                {{ $t('fontBrowser.scale') }}
                <select class="select select-bordered select-sm" v-model.number="scale">
                    <option :value="1">1×</option>
                    <option :value="2">2×</option>
                    <option :value="3">3×</option>
                    <option :value="4">4×</option>
                </select>
            </label>
            <label class="flex items-center gap-2 text-sm">
                <input type="checkbox" class="checkbox checkbox-primary checkbox-sm" v-model="showBounds" />
                {{ $t('fontBrowser.showBounds') }}
            </label>
        </div>

        <div v-if="loadError" class="alert alert-error">
            <span>{{ $t('fontBrowser.fontLoadError', {error: loadError}) }}</span>
        </div>
        <div v-else-if="loading" class="flex items-center gap-2 py-8">
            <span class="loading loading-spinner text-primary"></span>
            {{ $t('fontBrowser.loadingFont') }}
        </div>
        <div v-else-if="!font" class="py-8 opacity-70">{{ $t('fontBrowser.localFont') }}</div>

        <div class="overflow-auto">
            <canvas
                ref="canvasRef"
                class="pixelated border border-secondary bg-white"
                :width="clampDimension(canvasW, 128) * scale"
                :height="clampDimension(canvasH, 64) * scale"
                :style="{
                    width: `${clampDimension(canvasW, 128) * scale}px`,
                    height: `${clampDimension(canvasH, 64) * scale}px`,
                }"
            ></canvas>
        </div>

        <p v-if="stats" class="text-sm">
            {{ $t('fontBrowser.renderedSummary', {rendered: stats.rendered, total: stats.total}) }}
            <template v-if="stats.missingCodePoints.length">
                · {{ $t('fontBrowser.missing') }}:
                <span v-for="cp in stats.missingCodePoints" :key="cp" class="font-mono">
                    {{ cpToChar(cp) }}({{ cpToHex(cp) }})
                </span>
            </template>
        </p>

        <section v-if="font" class="flex flex-col gap-3 min-h-0">
            <h3 class="font-bold">{{ $t('fontBrowser.glyphs') }}</h3>
            <div v-for="group in glyphGroups" :key="group.block.id" class="card bg-neutral border border-secondary">
                <div class="card-body p-3 gap-2">
                    <div class="flex items-center gap-2">
                        <span class="font-bold text-sm">{{ blockLabel(group.block) }}</span>
                        <span class="opacity-60 text-xs">({{ group.codePoints.length }})</span>
                        <button
                            v-if="group.codePoints.length > GLYPH_RENDER_CAP"
                            class="btn btn-xs btn-outline ml-auto"
                            @click="toggleBlock(group.block.id)"
                        >
                            {{
                                expandedBlocks.has(group.block.id)
                                    ? $t('fontBrowser.showLessGlyphs')
                                    : $t('fontBrowser.showAllGlyphs', {count: group.codePoints.length})
                            }}
                        </button>
                    </div>
                    <div class="flex flex-wrap gap-1">
                        <button
                            v-for="cp in visibleGlyphs(group.block.id, group.codePoints)"
                            :key="cp"
                            class="btn btn-xs btn-outline font-mono min-w-8"
                            :title="cpToHex(cp)"
                            @click="insertGlyph(cp)"
                        >
                            {{ cpToChar(cp) }}
                        </button>
                    </div>
                </div>
            </div>
        </section>
    </div>
</template>

<style lang="css" scoped>
canvas.pixelated {
    image-rendering: pixelated;
    image-rendering: crisp-edges;
}
</style>
