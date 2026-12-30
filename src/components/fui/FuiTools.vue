<script
    lang="ts"
    setup
>
import { computed, onMounted, onUnmounted, toRefs } from 'vue';
import { useSession } from '../../core/session';
import { AbstractTool } from '../../editor/tools/abstract.tool';
import { logEvent } from '../../utils';
import Icon from '/src/components/layout/Icon.vue';

const emit = defineEmits(['toolClicked']);
const session = useSession();
const { platform } = toRefs(session.state);
const tools = computed(() => session.editor.getSupportedTools(platform.value));
const { activeTool } = toRefs(session.editor.state);

// Tool groups are separated by thin dividers in the vertical tool strip.
const TOOL_GROUPS: string[][] = [
    ['image', 'paint', 'string', 'textarea'],
    ['rect', 'panel', 'circle', 'ellipse', 'line', 'triangle', 'polygon'],
    ['button', 'switch', 'slider', 'checkbox'],
];

const groupedTools = computed(() => {
    const supported = Object.values(tools.value);
    const assigned = new Set<string>();
    const groups: AbstractTool[][] = [];

    TOOL_GROUPS.forEach((group) => {
        const groupTools = group
            .map((name) => supported.find((tool) => tool.getName() === name))
            .filter((tool): tool is AbstractTool => Boolean(tool));
        groupTools.forEach((tool) => assigned.add(tool.getName()));
        if (groupTools.length) {
            groups.push(groupTools);
        }
    });

    const remaining = supported.filter((tool) => !assigned.has(tool.getName()));
    if (remaining.length) {
        groups.push(remaining);
    }

    return groups;
});

function setActive(tool: AbstractTool, isLogged?: boolean) {
    session.editor.setTool(tool?.getName());
    isLogged && logEvent('select_tool', tool?.getName() ?? 'select');
}

function isActive(name: string) {
    return activeTool.value?.getName() === name;
}

function scaleUp() {
    session.scaleUp();
}

function scaleDown() {
    session.scaleDown();
}

const handleKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey) {
        if (event.key === '=') {
            event.preventDefault();
            scaleUp();
        }
        if (event.key === '-') {
            event.preventDefault();
            scaleDown();
        }
    }
};

onMounted(() => {
    window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeyDown);
});
</script>
<template>
    <div class="fui-tools flex flex-col items-center gap-1 py-1 h-full">
        <div
            class="tooltip tooltip-right no-animation"
            :data-tip="$t('tools.select')"
        >
            <button
                class="fui-tools__btn"
                :class="{ 'fui-tools__btn--active': activeTool == null }"
                type="button"
                :aria-label="$t('tools.select')"
                tabindex="-1"
                @mousedown.prevent
                @click="setActive(null, true)"
            >
                <Icon
                    type="select"
                    :primary="!!activeTool"
                    :class="{ 'text-black': activeTool == null }"
                ></Icon>
            </button>
        </div>
        <template
            v-for="(group, groupIndex) in groupedTools"
            :key="groupIndex"
        >
            <div class="fui-tools__divider"></div>
            <div
                v-for="tool in group"
                :key="tool.getName()"
                class="tooltip tooltip-right no-animation"
                :data-tip="tool.getTitle()"
            >
                <button
                    class="fui-tools__btn"
                    :class="{ 'fui-tools__btn--active': isActive(tool.getName()) }"
                    type="button"
                    :aria-label="tool.getTitle()"
                    tabindex="-1"
                    @mousedown.prevent
                    @click="setActive(tool, true)"
                >
                    <Icon
                        :type="tool.getIcon()"
                        :primary="!isActive(tool.getName())"
                        :class="{ 'text-black': isActive(tool.getName()) }"
                    ></Icon>
                </button>
            </div>
        </template>
        <div class="mt-auto flex flex-col items-center gap-1 w-full">
            <div class="fui-tools__divider"></div>
            <div
                class="tooltip tooltip-right no-animation"
                :data-tip="`${$t('editor.zoomIn')} (Ctrl+=)`"
            >
                <button
                    class="fui-tools__btn"
                    type="button"
                    :aria-label="$t('editor.zoomIn')"
                    tabindex="-1"
                    @mousedown.prevent
                    @click="scaleUp"
                >
                    <Icon
                        type="zoom-in"
                        primary
                    ></Icon>
                </button>
            </div>
            <div
                class="tooltip tooltip-right no-animation"
                :data-tip="`${$t('editor.zoomOut')} (Ctrl+-)`"
            >
                <button
                    class="fui-tools__btn"
                    type="button"
                    :aria-label="$t('editor.zoomOut')"
                    tabindex="-1"
                    @mousedown.prevent
                    @click="scaleDown"
                >
                    <Icon
                        type="zoom-out"
                        primary
                    ></Icon>
                </button>
            </div>
        </div>
    </div>
</template>
<style lang="css" scoped>
.fui-tools__btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 6px;
    border: none;
    background: transparent;
    cursor: pointer;
}

.fui-tools__btn:hover {
    background: #222;
}

.fui-tools__btn--active {
    background: var(--primary-color);
}

.fui-tools__divider {
    width: 24px;
    height: 1px;
    margin: 2px 0;
    background: var(--border-dark-color);
}
</style>
