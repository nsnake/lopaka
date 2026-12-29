<script lang="ts" setup>
import {computed} from 'vue';
import {AVAILABLE_LOCALES, getLocale, setLocale} from '/src/core/i18n';

const locale = computed({
    get: () => getLocale(),
    set: (value: string) => setLocale(value),
});
</script>
<template>
    <label
        for="interface-language"
        class="flex items-center gap-2"
    >
        {{ $t('language.label') }}:
        <select
            id="interface-language"
            class="select select-sm select-bordered"
            v-model="locale"
        >
            <option
                v-for="available in AVAILABLE_LOCALES"
                :key="available.code"
                :value="available.code"
            >
                {{ available.label }}
            </option>
        </select>
    </label>
</template>
