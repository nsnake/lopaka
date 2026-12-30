<script lang="ts" setup>
import {computed, onMounted, ref, watch} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {
    CodePointRange,
    cycleTriState,
    decodeTriFilter,
    encodeTriFilter,
    filterCatalogFonts,
    heightBounds,
    TriFilter,
    TriState,
    U8G2CatalogFont,
} from './catalog';
import {clearCatalogCaches, loadCatalog, loadGlyphIndex} from './data';

const MODE_KEYS = ['t', 'h', 'm', '8'];
const CHARSET_KEYS = ['zh', 'r', 'f', 'n', 'u', 'e', 's', 'c', 'i', 'j', 'k'];
const PAGE_SIZE = 200;

const route = useRoute();
const router = useRouter();

const fonts = ref<U8G2CatalogFont[]>([]);
const glyphRanges = ref<Map<string, CodePointRange[]>>(new Map());
const glyphIndexStatus = ref<'idle' | 'loading' | 'ready' | 'missing'>('idle');
const loading = ref(true);
const refreshing = ref(false);
const loadError = ref<string | null>(null);
const fetchedAt = ref<number | null>(null);
const fromCache = ref(false);
const visibleCount = ref(PAGE_SIZE);

const nameQuery = ref('');
const charText = ref('');
const minHeight = ref<number | undefined>(undefined);
const maxHeight = ref<number | undefined>(undefined);
const modeFilter = ref<TriFilter>({});
const charsetFilter = ref<TriFilter>({});

const bounds = computed(() => heightBounds(fonts.value));

function applyQueryToState() {
    const q = route.query;
    nameQuery.value = typeof q.q === 'string' ? q.q : '';
    charText.value = typeof q.chars === 'string' ? q.chars : '';
    minHeight.value = typeof q.hmin === 'string' && q.hmin ? parseInt(q.hmin, 10) : undefined;
    maxHeight.value = typeof q.hmax === 'string' && q.hmax ? parseInt(q.hmax, 10) : undefined;
    modeFilter.value = decodeTriFilter(typeof q.mode === 'string' ? q.mode : undefined, MODE_KEYS);
    charsetFilter.value = decodeTriFilter(typeof q.charset === 'string' ? q.charset : undefined, CHARSET_KEYS);
}

function stateToQuery(): Record<string, string> {
    const out: Record<string, string> = {};
    if (nameQuery.value.trim()) out.q = nameQuery.value.trim();
    if (charText.value.trim()) out.chars = charText.value.trim();
    if (minHeight.value !== undefined) out.hmin = String(minHeight.value);
    if (maxHeight.value !== undefined) out.hmax = String(maxHeight.value);
    const mode = encodeTriFilter(modeFilter.value);
    if (mode) out.mode = mode;
    const charset = encodeTriFilter(charsetFilter.value);
    if (charset) out.charset = charset;
    return out;
}

let syncingFromState = false;
watch(
    () => route.query,
    () => {
        if (syncingFromState) return;
        applyQueryToState();
    }
);

let queryTimer: ReturnType<typeof setTimeout> | null = null;
watch([nameQuery, charText, minHeight, maxHeight, modeFilter, charsetFilter], () => {
    visibleCount.value = PAGE_SIZE;
    if (queryTimer) clearTimeout(queryTimer);
    queryTimer = setTimeout(() => {
        const query = stateToQuery();
        const current = Object.fromEntries(
            Object.entries(route.query).filter(([, v]) => typeof v === 'string')
        ) as Record<string, string>;
        if (JSON.stringify(current) !== JSON.stringify(query)) {
            syncingFromState = true;
            router
                .replace({query})
                .finally(() => {
                    syncingFromState = false;
                });
        }
    }, 300);
});

const filtered = computed(() =>
    filterCatalogFonts(fonts.value, {
        query: nameQuery.value,
        charText: glyphIndexStatus.value === 'ready' ? charText.value : '',
        glyphRanges: glyphRanges.value,
        minHeight: minHeight.value,
        maxHeight: maxHeight.value,
        modeFilter: modeFilter.value,
        charsetFilter: charsetFilter.value,
    })
);

const visibleFonts = computed(() => filtered.value.slice(0, visibleCount.value));

function triLabel(key: string, state: TriState, label: string): string {
    if (state === 'include') return `✓ ${label}`;
    if (state === 'exclude') return `✗ ${label}`;
    return label;
}

function cycleMode(key: string) {
    modeFilter.value = {...modeFilter.value, [key]: cycleTriState(modeFilter.value[key] ?? 'any')};
}

function cycleCharset(key: string) {
    charsetFilter.value = {...charsetFilter.value, [key]: cycleTriState(charsetFilter.value[key] ?? 'any')};
}

function triButtonClass(state: TriState): string {
    if (state === 'include') return 'btn-primary btn-xs';
    if (state === 'exclude') return 'btn-error btn-xs btn-outline';
    return 'btn-xs btn-outline';
}

async function loadGlyphIndexInBackground(forceRefresh = false) {
    glyphIndexStatus.value = 'loading';
    try {
        glyphRanges.value = await loadGlyphIndex({forceRefresh});
        glyphIndexStatus.value = glyphRanges.value.size > 0 ? 'ready' : 'missing';
    } catch {
        glyphRanges.value = new Map();
        glyphIndexStatus.value = 'missing';
    }
}

async function load(forceRefresh = false) {
    if (forceRefresh) {
        refreshing.value = true;
        clearCatalogCaches();
    } else {
        loading.value = true;
    }
    loadError.value = null;
    try {
        const result = await loadCatalog({forceRefresh});
        fonts.value = result.fonts;
        fetchedAt.value = result.fetchedAt;
        fromCache.value = result.fromCache;
        const b = bounds.value;
        if (b) {
            if (minHeight.value === undefined) minHeight.value = b.min;
            if (maxHeight.value === undefined) maxHeight.value = b.max;
        }
        await loadGlyphIndexInBackground(forceRefresh);
    } catch (e) {
        loadError.value = e instanceof Error ? e.message : String(e);
        if (forceRefresh) glyphIndexStatus.value = charText.value ? 'missing' : 'idle';
    } finally {
        loading.value = false;
        refreshing.value = false;
    }
}

function fetchedLabel(): string {
    if (fetchedAt.value === null) return '';
    const time = new Date(fetchedAt.value).toLocaleString();
    return fromCache.value ? 'fontBrowser.cachedAt' : 'fontBrowser.fetchedAt';
}
onMounted(() => {
    applyQueryToState();
    void load(false);
});
</script>

<template>
    <div class="w-full max-w-[1600px] mx-auto p-4 flex flex-col lg:flex-row gap-4 flex-grow min-h-0">
        <aside class="lg:w-80 shrink-0 flex flex-col gap-4">
            <div class="card bg-neutral border border-secondary">
                <div class="card-body p-4 gap-3">
                    <h2 class="font-bold text-primary">{{ $t('fontBrowser.catalogTitle') }}</h2>
                    <input
                        type="search"
                        class="input input-bordered input-sm w-full"
                        v-model="nameQuery"
                        :placeholder="$t('fontBrowser.searchNamePlaceholder')"
                        spellcheck="false"
                    />
                    <label class="form-control">
                        <span class="label-text text-sm">{{ $t('fontBrowser.charSearchLabel') }}</span>
                        <input
                            type="search"
                            class="input input-bordered input-sm w-full"
                            v-model="charText"
                            :placeholder="$t('fontBrowser.charSearchPlaceholder')"
                            spellcheck="false"
                        />
                    </label>
                    <div v-if="bounds" class="form-control gap-2">
                        <span class="label-text text-sm">{{ $t('fontBrowser.height') }}</span>
                        <label class="flex items-center gap-2 text-xs">
                            <span class="w-16">{{ $t('fontBrowser.heightMin') }}</span>
                            <input
                                type="range"
                                class="range range-xs range-primary flex-1"
                                :min="bounds.min"
                                :max="bounds.max"
                                v-model.number="minHeight"
                            />
                            <span class="w-8 text-right font-mono">{{ minHeight }}px</span>
                        </label>
                        <label class="flex items-center gap-2 text-xs">
                            <span class="w-16">{{ $t('fontBrowser.heightMax') }}</span>
                            <input
                                type="range"
                                class="range range-xs range-primary flex-1"
                                :min="bounds.min"
                                :max="bounds.max"
                                v-model.number="maxHeight"
                            />
                            <span class="w-8 text-right font-mono">{{ maxHeight }}px</span>
                        </label>
                    </div>
                    <div>
                        <div class="label-text text-sm mb-1">{{ $t('fontBrowser.mode') }}</div>
                        <div class="flex flex-wrap gap-1">
                            <button
                                v-for="key in MODE_KEYS"
                                :key="key"
                                class="btn"
                                :class="triButtonClass(modeFilter[key] ?? 'any')"
                                @click="cycleMode(key)"
                            >
                                {{ triLabel(key, modeFilter[key] ?? 'any', $t(`fontBrowser.modes.${key}`)) }}
                            </button>
                        </div>
                    </div>
                    <div>
                        <div class="label-text text-sm mb-1">{{ $t('fontBrowser.charset') }}</div>
                        <div class="flex flex-wrap gap-1">
                            <button
                                v-for="key in CHARSET_KEYS"
                                :key="key"
                                class="btn"
                                :class="triButtonClass(charsetFilter[key] ?? 'any')"
                                @click="cycleCharset(key)"
                            >
                                {{ triLabel(key, charsetFilter[key] ?? 'any', $t(`fontBrowser.charsets.${key}`)) }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div class="card bg-neutral border border-secondary">
                <div class="card-body p-4 gap-2">
                    <button class="btn btn-primary btn-sm" :disabled="loading || refreshing" @click="load(true)">
                        <span v-if="refreshing" class="loading loading-spinner loading-xs"></span>
                        {{ refreshing ? $t('fontBrowser.refreshing') : $t('fontBrowser.refresh') }}
                    </button>
                    <p v-if="fetchedAt !== null" class="text-xs opacity-70">
                        {{ $t(fetchedLabel(), {time: new Date(fetchedAt).toLocaleString()}) }}
                    </p>
                    <p v-if="glyphIndexStatus === 'loading'" class="text-xs opacity-70">
                        {{ $t('fontBrowser.glyphIndexLoading') }}
                    </p>
                    <p v-else-if="glyphIndexStatus === 'ready'" class="text-xs opacity-70">
                        {{ $t('fontBrowser.glyphIndexReady', {count: glyphRanges.size}) }}
                    </p>
                    <p v-else-if="glyphIndexStatus === 'missing' && charText" class="text-xs text-warning">
                        {{ $t('fontBrowser.glyphIndexMissing') }}
                    </p>
                    <RouterLink class="btn btn-sm btn-outline" :to="{name: 'font-preview-local'}">
                        {{ $t('fontBrowser.localFont') }}
                    </RouterLink>
                </div>
            </div>
        </aside>

        <section class="flex-1 min-w-0 flex flex-col gap-2">
            <div class="flex items-center gap-3">
                <span class="font-mono text-sm">
                    {{ $t('fontBrowser.fontCount', {shown: filtered.length, total: fonts.length}) }}
                </span>
                <span v-if="loading" class="loading loading-spinner loading-sm text-primary"></span>
            </div>
            <div v-if="loadError" class="alert alert-error">
                <span>{{ $t('fontBrowser.loadError', {error: loadError}) }}</span>
            </div>
            <div v-else-if="!loading && filtered.length === 0" class="text-center py-16 opacity-70">
                {{ $t('fontBrowser.noFonts') }}
            </div>
            <ul class="flex flex-col gap-1 overflow-y-auto pr-1">
                <li v-for="font in visibleFonts" :key="font.name">
                    <RouterLink
                        class="flex items-center gap-3 rounded-box bg-neutral border border-secondary px-3 py-2 hover:border-primary"
                        :to="{
                            name: 'font-preview',
                            params: {symbol: font.name},
                            query: charText.trim() ? {text: charText.trim()} : undefined,
                        }"
                    >
                        <span class="badge badge-primary badge-sm font-mono w-12 shrink-0">
                            {{ font.height > 0 ? font.height : '?' }}
                        </span>
                        <span class="font-mono truncate">{{ font.stripped }}</span>
                        <span class="ml-auto flex gap-1 shrink-0">
                            <span class="badge badge-outline badge-sm">{{ font.mode }}</span>
                            <span class="badge badge-outline badge-sm">
                                {{ $t(`fontBrowser.charsets.${font.charsetKey}`) }}
                            </span>
                            <span v-if="glyphRanges.get(font.name)" class="badge badge-outline badge-sm">
                                {{ glyphRanges.get(font.name)!.reduce((n, [a, b]) => n + (b - a + 1), 0) }}
                            </span>
                        </span>
                    </RouterLink>
                </li>
            </ul>
            <button
                v-if="filtered.length > visibleFonts.length"
                class="btn btn-outline btn-sm self-center"
                @click="visibleCount += PAGE_SIZE"
            >
                {{ $t('fontBrowser.showMore') }} ({{ filtered.length - visibleFonts.length }})
            </button>
        </section>
    </div>
</template>
