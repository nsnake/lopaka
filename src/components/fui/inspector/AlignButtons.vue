<script lang="ts" setup>
import Icon from '/src/components/layout/Icon.vue';
import Button from '/src/components/layout/Button.vue';

const tools = [
    {
        type: 'align_left',
        titleKey: 'align.left',
        icon: 'align_left',
    },
    {
        type: 'align_center_h',
        titleKey: 'align.centerH',
        icon: 'align_center_h',
    },
    {
        type: 'align_right',
        titleKey: 'align.right',
        icon: 'align_right',
    },
    {
        type: 'align_top',
        titleKey: 'align.top',
        icon: 'align_top',
    },
    {
        type: 'align_center_v',
        titleKey: 'align.centerV',
        icon: 'align_center_v',
    },
    {
        type: 'align_bottom',
        titleKey: 'align.bottom',
        icon: 'align_bottom',
    },
];
const emit = defineEmits(['align']);
</script>

<template>
    <div class="flex justify-between mb-2">
        <Button
            v-for="(tool, idx) in tools"
            :key="idx"
            isIcon
            variant="primary border-secondary"
            @click="$emit('align', tool.type)"
            :title="$t(tool.titleKey)"
        >
            <Icon :type="tool.icon"></Icon>
        </Button>
    </div>
</template>

<style></style>
