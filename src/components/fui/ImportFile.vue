<script
    lang="ts"
    setup
>
import { defineProps, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSession } from '../../core/session';
import { logEvent, readTextFileAsync } from '../../utils';
import { IMPORT_ACCEPT, importFromText } from '../../core/page-transfer';

const props = defineProps<{
    title: string;
    active?: boolean;
    type?: 'image' | 'code';
    project_id?: number;
    isSandbox?: boolean;
}>();

const emit = defineEmits(['setActiveTab', 'uploading']);

const fileInput = ref(null);
const { t } = useI18n();

const session = useSession();
const fileLoadedCounter = ref(0);
const isLoading = ref(false);

async function onFileChange(e) {
    const file = e.target.files[0];
    if (!file?.name) {
        return;
    }
    try {
        const fileResult = await readTextFileAsync(file);
        await importFromText(session, fileResult);
        emit('setActiveTab', 'code');
    } catch (error) {
        session.state.warnings = [
            ...session.state.warnings,
            t('editorMenu.importFailed', { error: error?.message ?? error }),
        ];
    }

    isLoading.value = false;
    resetFileInput();
}

function resetFileInput() {
    fileInput.value = null;
    fileLoadedCounter.value++;
}
</script>
<template>
    <label
        class="text-primary font-sans mr-2 underline decoration-dotted cursor-pointer flex items-center content-center"
        @click="logEvent(`button_import_${type}`)"
    >
        <slot></slot>
        <input
            type="file"
            style="position: fixed; top: -100%"
            :accept="type === 'image' ? 'image/*' : IMPORT_ACCEPT"
            @change="onFileChange"
            ref="fileInput"
            :key="fileLoadedCounter"
            :multiple="type === 'image'"
            :disabled="isLoading"
        />
        {{ title }}
        <div
            v-if="isLoading"
            class="loading loading-sm loading-spinner"
        ></div>
    </label>
</template>
<style lang="css"></style>
