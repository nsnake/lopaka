/**
 * Model-agnostic agent loop driving the editor through `AiToolAdapter`.
 *
 * One user request runs as: preload the readable editor state, then alternate
 * model replies and (serial) tool executions until the model answers without
 * tool calls, the step budget is exhausted, the caller aborts, or the model
 * service fails. Mutating tools in a turn are wrapped in one history batch so
 * a single undo reverts the whole turn. The loop is plain TypeScript with
 * injected client/adapter/hooks, so it is testable with a scripted fake model.
 */

import type {AiMessage, AiModelClient, AiToolDefinition} from './llm-client';
import {AiClientError} from './llm-client';

export type AiToolExecutor = {
    definitions(): AiToolDefinition[];
    execute(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>;
    isMutating(name: string): boolean;
    has(name: string): boolean;
};

export type AiHistoryBatch = {
    batchStart(): void;
    batchEnd(): void;
};

export type AiEditorSnapshot = {
    platform?: string | null;
    displayWidth?: number;
    displayHeight?: number;
    background?: string | null;
    fonts?: string[];
};

/** Read tools fetched before the first model call so the model never guesses the screen. */
export const AI_PRELOAD_TOOLS = ['lopaka_get_screen_summary', 'lopaka_list_layers', 'lopaka_get_capabilities'] as const;

export function buildAiSystemPrompt(snapshot: AiEditorSnapshot = {}): string {
    const lines = [
        'You operate the Lopaka embedded-graphics editor through the provided tools. Build or edit the design by calling tools; never output C++ code or raw layer state as a substitute for tool calls.',
        'Coordinates are native display pixels with the origin at the top-left; use integers and keep every layer inside the display bounds.',
        'For text layers, x/y mean the top-left corner of the rendered text.',
        'Before editing existing layers, rely on the preloaded layer list (or lopaka_list_layers/lopaka_get_layer) and address layers by layerId. Only set properties the active platform supports for that layer type.',
        'Use lopaka_search_assets for built-in icons and already-imported images. The paint tool only creates an empty paint layer for the user to draw on, so prefer shapes/widgets/assets for finished artwork.',
        'Not available: duplicating layers, clearing the whole screen, importing a new image file, undo/redo, exporting or downloading files. Do not attempt these.',
        'When the design matches the request, finish with a short summary of what was created or changed.',
    ];
    if (snapshot.platform) lines.push(`Active platform: ${snapshot.platform}.`);
    if (snapshot.displayWidth && snapshot.displayHeight) {
        lines.push(`Display size: ${snapshot.displayWidth}x${snapshot.displayHeight} pixels.`);
    }
    if (snapshot.background) lines.push(`Screen background: ${snapshot.background}.`);
    if (snapshot.fonts?.length) lines.push(`Fonts available on this platform: ${snapshot.fonts.join(', ')}.`);
    return lines.join('\n');
}

export type AgentToolCallRecord = {
    name: string;
    args: Record<string, unknown>;
    result: unknown;
    mutating: boolean;
    ok: boolean;
};

export type AgentLoopHooks = {
    onToolCallStart?: (call: {name: string; args: Record<string, unknown>; mutating: boolean}) => void;
    onToolCallEnd?: (record: AgentToolCallRecord) => void;
    onAssistantMessage?: (text: string) => void;
};

export type AgentTurnStatus = 'completed' | 'max_steps' | 'aborted' | 'error';

export type AgentTurnResult = {
    status: AgentTurnStatus;
    text: string | null;
    toolCalls: AgentToolCallRecord[];
    error: string | null;
    messages: AiMessage[];
};

export type RunAgentTurnOptions = {
    client: AiModelClient;
    tools: AiToolExecutor;
    userText: string;
    snapshot?: AiEditorSnapshot;
    maxSteps?: number;
    useVision?: boolean;
    history?: AiHistoryBatch;
    signal?: AbortSignal;
    hooks?: AgentLoopHooks;
    preloadTools?: readonly string[];
};

function isRecord(value: unknown): value is Record<string, any> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function resultOk(result: unknown): boolean {
    return !(isRecord(result) && result.ok === false);
}

/** Keep huge PNG data URLs out of text tool results; vision models receive the image as a content part instead. */
function modelVisibleResult(result: unknown): unknown {
    if (!isRecord(result) || !isRecord(result.data) || typeof result.data.pngDataUrl !== 'string') return result;
    return {...result, data: {...result.data, pngDataUrl: '[omitted from text result]'}};
}

function extractPngDataUrl(result: unknown): string | undefined {
    if (!isRecord(result) || !isRecord(result.data)) return undefined;
    return typeof result.data.pngDataUrl === 'string' ? result.data.pngDataUrl : undefined;
}

export async function runAgentTurn(options: RunAgentTurnOptions): Promise<AgentTurnResult> {
    const {client, tools, userText, signal, hooks} = options;
    const maxSteps = Math.max(1, Math.trunc(options.maxSteps ?? 20));
    const messages: AiMessage[] = [
        {role: 'system', content: buildAiSystemPrompt(options.snapshot ?? {})},
        {role: 'user', content: userText},
    ];
    const toolCalls: AgentToolCallRecord[] = [];
    let batchStarted = false;
    const startBatchIfNeeded = (mutating: boolean) => {
        if (mutating && options.history && !batchStarted) {
            batchStarted = true;
            options.history.batchStart();
        }
    };
    const closeBatch = () => {
        if (batchStarted) {
            batchStarted = false;
            options.history?.batchEnd();
        }
    };
    const finish = (status: AgentTurnStatus, text: string | null, error: string | null): AgentTurnResult => {
        closeBatch();
        return {status, text, toolCalls, error, messages};
    };

    try {
        // Preload the readable state so the first model answer is grounded.
        const preloadTools = options.preloadTools ?? AI_PRELOAD_TOOLS;
        const preloaded: Record<string, unknown> = {};
        for (const name of preloadTools) {
            if (signal?.aborted) throw new AiClientError('aborted', 'The request was stopped.');
            if (!tools.has(name)) continue;
            try {
                preloaded[name] = await tools.execute(name, {}, signal);
            } catch {
                // A failed preload is context, not a turn failure; the model can retry the read itself.
            }
        }
        if (Object.keys(preloaded).length) {
            messages.push({
                role: 'user',
                content: `Current editor state (preloaded reads):\n${JSON.stringify(preloaded)}`,
            });
        }

        const definitions = tools.definitions();
        for (let round = 0; round < maxSteps; round++) {
            if (signal?.aborted) throw new AiClientError('aborted', 'The request was stopped.');
            const reply = await client.chat({messages, tools: definitions, signal});
            const assistant = reply.message;
            messages.push({
                role: 'assistant',
                content: assistant.content,
                ...(assistant.tool_calls?.length ? {tool_calls: assistant.tool_calls} : {}),
            });
            if (assistant.content) hooks?.onAssistantMessage?.(assistant.content);

            if (!assistant.tool_calls?.length) {
                return finish('completed', assistant.content, null);
            }

            for (const call of assistant.tool_calls) {
                if (signal?.aborted) throw new AiClientError('aborted', 'The request was stopped.');
                const name = call.function.name;
                const mutating = tools.isMutating(name);
                let args: Record<string, unknown> = {};
                let argsError: string | null = null;
                try {
                    const parsed = JSON.parse(call.function.arguments || '{}');
                    if (!isRecord(parsed)) throw new Error('Tool arguments must be a JSON object.');
                    args = parsed;
                } catch (error) {
                    argsError = error instanceof Error ? error.message : 'Invalid tool arguments.';
                }

                hooks?.onToolCallStart?.({name, args, mutating});
                startBatchIfNeeded(mutating && !argsError);
                let result: unknown;
                if (argsError) {
                    result = {ok: false, error: {code: 'invalid_input', message: `Tool arguments were not valid JSON: ${argsError}`}};
                } else {
                    result = await tools.execute(name, args, signal);
                }
                const record: AgentToolCallRecord = {name, args, result, mutating, ok: resultOk(result)};
                toolCalls.push(record);
                hooks?.onToolCallEnd?.(record);

                const visible = modelVisibleResult(result);
                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    name,
                    content: JSON.stringify(visible),
                });

                const png = options.useVision ? extractPngDataUrl(result) : undefined;
                if (png) {
                    messages.push({
                        role: 'user',
                        content: [
                            {type: 'text', text: 'Canvas screenshot after the tool call above:'},
                            {type: 'image_url', image_url: {url: png}},
                        ],
                    });
                }
            }
        }

        // Step budget exhausted: one tool-free round to summarize instead of looping forever.
        let summary: string | null = null;
        try {
            const finalReply = await client.chat({
                messages: [
                    ...messages,
                    {role: 'user', content: 'Tool budget exhausted. Summarize what is done and what remains, without calling tools.'},
                ],
                signal,
            });
            summary = finalReply.message.content;
        } catch {
            summary = null;
        }
        return finish(
            'max_steps',
            summary ?? `Stopped after ${maxSteps} tool rounds. Completed steps are kept on the canvas and can be undone in one step.`,
            null
        );
    } catch (error) {
        if ((error instanceof AiClientError && error.code === 'aborted') || signal?.aborted) {
            return finish('aborted', null, 'The request was stopped.');
        }
        const message = error instanceof Error ? error.message : 'The assistant run failed.';
        return finish('error', null, message);
    }
}
