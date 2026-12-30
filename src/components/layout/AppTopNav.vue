<script lang="ts" setup>
import LanguageSelect from '/src/components/fui/LanguageSelect.vue';
</script>

<template>
    <header class="app-topnav navbar bg-neutral border-b border-secondary min-h-12 px-3 py-1 z-40">
        <div class="navbar-start min-w-0">
            <span class="font-mono font-bold text-primary px-2 select-none">lopaka</span>
            <ul class="menu menu-horizontal px-1 gap-1">
                <li>
                    <RouterLink :to="{name: 'editor'}">
                        {{ $t('nav.editor') }}
                    </RouterLink>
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
    </header>
</template>

<style lang="css" scoped>
.app-topnav :deep(.router-link-active) {
    background-color: #ff8200;
    color: #1c0e02;
    font-weight: 700;
}
</style>
