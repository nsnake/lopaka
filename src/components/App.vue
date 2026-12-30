<script lang="ts" setup>
import AppTopNav from './layout/AppTopNav.vue';
</script>

<template>
    <div class="flex flex-col flex-grow min-h-0">
        <AppTopNav></AppTopNav>
        <main class="flex flex-col flex-grow min-h-0">
            <RouterView></RouterView>
        </main>
    </div>
</template>
