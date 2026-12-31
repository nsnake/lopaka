<script
    lang="ts"
    setup
>
import {computed, ref, shallowRef, watch} from 'vue';
import {useI18n} from 'vue-i18n';
import {useSession, type Session} from '../../core/session';
import Button from '/src/components/layout/Button.vue';
import Icon from '/src/components/layout/Icon.vue';
import {runAgentTurn, type AgentToolCallRecord} from '/src/core/ai/agent-loop';
import {
    createOpenAiCompatibleClient,
    getAiConfigReadiness,
    loadAiConfig,
    saveAiConfig,
    type AiConfig,
} from '/src/core/ai/llm-client';
import {buildAiEditorSnapshot, createAiToolAdapter} from '/src/core/ai/session-tools';
import {logEvent} from '../../utils';

const props = defineProps<{
    readonly?: boolean;
}>();

const emit = defineEmits(['close']);

const {t} = useI18n();
const session = useSession() as unknown as Session;

type PanelMessage = {role: 'user' | 'assistant' | 'system'; text: string};
type PanelToolRecord = {name: string; ok: boolean; mutating: boolean; summary: string};

const config = ref<AiConfig>(loadAiConfig());
const settingsOpen = ref(getAiConfigReadiness(config.value) !== 'ready');
const messages = ref<PanelMessage[]>([]);
const toolRecords = ref<PanelToolRecord[]>([]);
const inputText = ref('');
const running = ref(false);
const errorText = ref('');
const abortController = shallowRef<AbortController | null>(null);

const canSend = computed(() => !props.readonly && !running.value && inputText.value.trim().length > 0);

watch(
    config,
    (value) => saveAiConfig(value),
    {deep: true}
);

function summarizeResult(record: AgentToolCallRecord): string {
    let text = '';
    try {
        text = JSON.stringify(record.result);
    } catch {
        text = String(record.result);
    }
    return text.replace(/data:image\/[^"\\]+/g, '[screenshot]').slice(0, 400);
}

function stop() {
    abortController.value?.abort();
}

async function send() {
    const text = inputText.value.trim();
    if (!text || running.value || props.readonly) return;
    if (getAiConfigReadiness(config.value) !== 'ready') {
        errorText.value = t('ai.missingConfig');
        settingsOpen.value = true;
        return;
    }
    saveAiConfig(config.value);
    messages.value.push({role: 'user', text});
    inputText.value = '';
    errorText.value = '';
    running.value = true;
    const controller = new AbortController();
    abortController.value = controller;
    try {
        const client = createOpenAiCompatibleClient(config.value);
        const adapter = createAiToolAdapter(session);
        const result = await runAgentTurn({
            client,
            tools: adapter,
            userText: text,
            snapshot: buildAiEditorSnapshot(session),
            maxSteps: config.value.maxSteps,
            useVision: config.value.useVision,
            history: session.history,
            signal: controller.signal,
            hooks: {
                onToolCallEnd: (record) => {
                    toolRecords.value.push({
                        name: record.name,
                        ok: record.ok,
                        mutating: record.mutating,
                        summary: summarizeResult(record),
                    });
                },
            },
        });
        if (result.text) {
            messages.value.push({role: 'assistant', text: result.text});
        }
        if (result.status === 'aborted') {
            errorText.value = t('ai.stopped');
        } else if (result.status === 'max_steps') {
            errorText.value = t('ai.maxStepsReached');
        } else if (result.status === 'error') {
            errorText.value = result.error ?? t('ai.failed');
        }
    } catch (error) {
        errorText.value = error instanceof Error ? error.message : t('ai.failed');
    } finally {
        running.value = false;
        abortController.value = null;
    }
    logEvent('ai_assistant_run');
}

function onInputKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        void send();
    }
}
</script>
<template>
    <div class="fui-ai-panel flex flex-col h-[320px] min-h-0">
        <div class="flex items-center justify-between gap-2 px-2 py-1 border-b border-secondary">
            <div class="text-sm font-bold truncate flex items-center gap-1">
                <Icon
                    type="ai"
                    sm
                />
                {{ $t('ai.title') }}
            </div>
            <div class="flex items-center gap-2">
                <button
                    class="fui-ai-panel__icon-btn"
                    type="button"
                    tabindex="-1"
                    :title="$t('ai.settings')"
                    @click="settingsOpen = !settingsOpen"
                >
                    <Icon
                        type="cog"
                        sm
                    />
                </button>
                <button
                    class="fui-ai-panel__icon-btn"
                    type="button"
                    tabindex="-1"
                    :title="$t('ai.closeTip')"
                    @click="emit('close')"
                >
                    <Icon
                        type="x"
                        sm
                    />
                </button>
            </div>
        </div>

        <div
            v-if="settingsOpen"
            class="grid grid-cols-2 gap-2 px-3 py-2 border-b border-secondary text-sm"
        >
            <label class="flex flex-col gap-1">
                <span>{{ $t('ai.baseUrl') }}</span>
                <input
                    class="input input-bordered input-sm w-full"
                    type="text"
                    v-model="config.baseUrl"
                    :disabled="readonly"
                />
            </label>
            <label class="flex flex-col gap-1">
                <span>{{ $t('ai.model') }}</span>
                <input
                    class="input input-bordered input-sm w-full"
                    type="text"
                    v-model="config.model"
                    :disabled="readonly"
                />
            </label>
            <label class="flex flex-col gap-1">
                <span>{{ $t('ai.apiKey') }}</span>
                <input
                    class="input input-bordered input-sm w-full"
                    type="password"
                    autocomplete="off"
                    v-model="config.apiKey"
                    :disabled="readonly"
                />
                <span class="text-xs opacity-70">{{ $t('ai.apiKeyStoredLocally') }}</span>
            </label>
            <div class="flex items-end gap-4">
                <label class="flex flex-col gap-1">
                    <span>{{ $t('ai.maxSteps') }}</span>
                    <input
                        class="input input-bordered input-sm w-24"
                        type="number"
                        min="1"
                        max="50"
                        v-model.number="config.maxSteps"
                        :disabled="readonly"
                    />
                </label>
                <label class="flex items-center gap-2 pb-2">
                    <input
                        type="checkbox"
                        class="checkbox checkbox-sm"
                        v-model="config.useVision"
                        :disabled="readonly"
                    />
                    <span>{{ $t('ai.useVision') }}</span>
                </label>
            </div>
        </div>

        <div
            v-if="errorText"
            class="alert alert-warning text-sm mx-3 mt-2 py-1"
        >
            <span>{{ errorText }}</span>
        </div>
        <div
            v-if="readonly"
            class="text-sm opacity-70 px-3 pt-2"
        >
            {{ $t('ai.readonlyTip') }}
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto px-3 py-2 flex flex-col gap-2">
            <div
                v-for="(message, idx) in messages"
                :key="idx"
                class="text-sm whitespace-pre-wrap"
                :class="message.role === 'user' ? 'self-end text-right' : 'self-start'"
            >
                <span
                    class="inline-block rounded-md px-2 py-1"
                    :class="message.role === 'user' ? 'bg-primary text-primary-content' : 'bg-base-200'"
                >
                    {{ message.text }}
                </span>
            </div>
            <div
                v-if="running"
                class="text-sm opacity-70 flex items-center gap-2"
            >
                <span class="loading loading-spinner loading-xs"></span>
                {{ $t('ai.running') }}
            </div>
            <details
                v-if="toolRecords.length"
                class="text-xs opacity-80"
            >
                <summary class="cursor-pointer">{{ $t('ai.toolCalls') }} ({{ toolRecords.length }})</summary>
                <ul class="mt-1 flex flex-col gap-1">
                    <li
                        v-for="(record, idx) in toolRecords"
                        :key="idx"
                        class="break-all"
                    >
                        <span :class="record.ok ? 'text-success' : 'text-error'">{{ record.ok ? '✓' : '✗' }}</span>
                        <code>{{ record.name }}</code>
                        <span class="opacity-60"> {{ record.summary }}</span>
                    </li>
                </ul>
            </details>
        </div>

        <div class="flex items-end gap-2 px-3 pb-2">
            <textarea
                class="textarea textarea-bordered textarea-sm flex-1 min-h-10 max-h-24"
                rows="2"
                v-model="inputText"
                :placeholder="$t('ai.placeholder')"
                :disabled="readonly || running"
                @keydown="onInputKeydown"
            ></textarea>
            <Button
                v-if="running"
                danger
                filled
                :title="$t('ai.stop')"
                @click="stop"
            >
                {{ $t('ai.stop') }}
            </Button>
            <Button
                v-else
                success
                filled
                :disabled="!canSend"
                :title="$t('ai.send')"
                @click="send"
            >
                {{ $t('ai.send') }}
            </Button>
        </div>
    </div>
</template>
<style lang="css" scoped>
.fui-ai-panel__icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 9999px;
    border: none;
    background: #222;
    color: var(--primary-color);
    cursor: pointer;
}
</style>
