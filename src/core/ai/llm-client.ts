/**
 * OpenAI-compatible model client plus BYOK configuration storage.
 *
 * The editor talks to whatever chat-completions endpoint the user configures
 * (a hosted provider, a gateway, or a local server such as Ollama). The API
 * key is only ever kept in the current browser's local storage and sent as a
 * bearer header to that endpoint; runtime defaults from
 * `window.LOPAKA_CONFIG.ai` may provide baseUrl/model but never a key.
 */

export const AI_CONFIG_STORAGE_KEY = 'lopaka_ai_config';

export type AiConfig = {
    baseUrl: string;
    model: string;
    apiKey: string;
    maxSteps: number;
    useVision: boolean;
};

export const DEFAULT_AI_CONFIG: AiConfig = {
    baseUrl: 'https://api.openai.com/v1',
    model: '',
    apiKey: '',
    maxSteps: 20,
    useVision: false,
};

export const AI_MAX_STEPS_MIN = 1;
export const AI_MAX_STEPS_MAX = 50;
export const AI_DEFAULT_TIMEOUT_MS = 120_000;

export type AiConfigReadiness = 'ready' | 'missing_base_url' | 'missing_model';

export function normalizeBaseUrl(value: unknown): string {
    if (typeof value !== 'string') return DEFAULT_AI_CONFIG.baseUrl;
    const trimmed = value.trim().replace(/\/+$/, '');
    return trimmed.length ? trimmed : DEFAULT_AI_CONFIG.baseUrl;
}

function clampMaxSteps(value: unknown): number {
    const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return DEFAULT_AI_CONFIG.maxSteps;
    return Math.max(AI_MAX_STEPS_MIN, Math.min(AI_MAX_STEPS_MAX, Math.trunc(parsed)));
}

/** Parse an unknown stored value into a complete config, falling back to defaults field by field. */
export function parseAiConfig(input: unknown): AiConfig {
    let raw: Record<string, unknown> = {};
    if (typeof input === 'string') {
        try {
            const parsed = JSON.parse(input);
            if (parsed && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
        } catch {
            raw = {};
        }
    } else if (input && typeof input === 'object') {
        raw = input as Record<string, unknown>;
    }
    return {
        baseUrl: normalizeBaseUrl(raw.baseUrl),
        model: typeof raw.model === 'string' ? raw.model.trim() : '',
        apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
        maxSteps: clampMaxSteps(raw.maxSteps),
        useVision: raw.useVision === true,
    };
}

/** Base URL/model defaults shipped with a deployment (never an API key). */
export function runtimeAiDefaults(
    runtimeConfig: {ai?: {baseUrl?: unknown; model?: unknown}} | null | undefined = typeof window !== 'undefined'
        ? window.LOPAKA_CONFIG
        : undefined
): Partial<AiConfig> {
    const ai = runtimeConfig?.ai;
    if (!ai) return {};
    return {
        ...(typeof ai.baseUrl === 'string' && ai.baseUrl.trim() ? {baseUrl: normalizeBaseUrl(ai.baseUrl)} : {}),
        ...(typeof ai.model === 'string' && ai.model.trim() ? {model: ai.model.trim()} : {}),
    };
}

/** Stored (user) values win over deployment defaults; defaults only fill blanks. */
export function resolveAiConfig(stored: Partial<AiConfig>, defaults: Partial<AiConfig> = runtimeAiDefaults()): AiConfig {
    const merged = parseAiConfig({...defaults, ...stored});
    if (!merged.model && defaults.model) merged.model = defaults.model;
    if (stored.baseUrl === undefined && defaults.baseUrl) merged.baseUrl = normalizeBaseUrl(defaults.baseUrl);
    return merged;
}

type AiStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): AiStorage | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

export function loadAiConfig(storage: AiStorage | null = defaultStorage()): AiConfig {
    let raw: string | null = null;
    try {
        raw = storage?.getItem(AI_CONFIG_STORAGE_KEY) ?? null;
    } catch {
        raw = null;
    }
    return resolveAiConfig(parseAiConfig(raw));
}

export function saveAiConfig(config: AiConfig, storage: AiStorage | null = defaultStorage()): void {
    try {
        storage?.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(parseAiConfig(config)));
    } catch {
        // Storage can be unavailable (private mode); the in-memory config still works for the session.
    }
}

export function getAiConfigReadiness(config: AiConfig): AiConfigReadiness {
    if (!config.baseUrl.trim()) return 'missing_base_url';
    if (!config.model.trim()) return 'missing_model';
    return 'ready';
}

export type AiContentPart =
    | {type: 'text'; text: string}
    | {type: 'image_url'; image_url: {url: string}};

export type AiToolCall = {
    id: string;
    type: 'function';
    function: {name: string; arguments: string};
};

export type AiMessage = {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string | AiContentPart[] | null;
    tool_calls?: AiToolCall[];
    tool_call_id?: string;
    name?: string;
};

export type AiToolDefinition = {
    type: 'function';
    function: {
        name: string;
        description?: string;
        parameters: Record<string, unknown>;
    };
};

export type AiChatResult = {
    message: {
        role: 'assistant';
        content: string | null;
        tool_calls?: AiToolCall[];
    };
    finishReason: string | null;
    model?: string;
};

export type AiModelClient = {
    chat(input: {messages: AiMessage[]; tools?: AiToolDefinition[]; signal?: AbortSignal}): Promise<AiChatResult>;
};

export type AiClientErrorCode = 'missing_model' | 'http_error' | 'network_error' | 'timeout' | 'aborted' | 'invalid_response';

export class AiClientError extends Error {
    code: AiClientErrorCode;
    status?: number;

    constructor(code: AiClientErrorCode, message: string, status?: number) {
        super(message);
        this.name = 'AiClientError';
        this.code = code;
        this.status = status;
    }
}

function isAbortError(error: unknown): boolean {
    return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export function createOpenAiCompatibleClient(
    config: AiConfig,
    fetchFn: typeof fetch = (input, init) => fetch(input, init),
    options: {timeoutMs?: number} = {}
): AiModelClient {
    const timeoutMs = options.timeoutMs ?? AI_DEFAULT_TIMEOUT_MS;
    return {
        async chat({messages, tools, signal}) {
            const resolved = parseAiConfig(config);
            if (getAiConfigReadiness(resolved) !== 'ready') {
                throw new AiClientError('missing_model', 'Configure a model name before sending a request.');
            }
            if (signal?.aborted) {
                throw new AiClientError('aborted', 'The request was stopped.');
            }

            const controller = new AbortController();
            let timedOut = false;
            const timer = setTimeout(() => {
                timedOut = true;
                controller.abort();
            }, timeoutMs);
            const onExternalAbort = () => controller.abort();
            signal?.addEventListener('abort', onExternalAbort, {once: true});

            try {
                const response = await fetchFn(`${resolved.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(resolved.apiKey ? {Authorization: `Bearer ${resolved.apiKey}`} : {}),
                    },
                    body: JSON.stringify({
                        model: resolved.model,
                        messages,
                        ...(tools?.length ? {tools, tool_choice: 'auto'} : {}),
                    }),
                    signal: controller.signal,
                });

                if (!response.ok) {
                    let detail = '';
                    try {
                        detail = (await response.text()).slice(0, 200);
                    } catch {
                        detail = '';
                    }
                    throw new AiClientError(
                        'http_error',
                        `Model service returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
                        response.status
                    );
                }

                let payload: any;
                try {
                    payload = await response.json();
                } catch {
                    throw new AiClientError('invalid_response', 'Model service returned a non-JSON response.');
                }
                const message = payload?.choices?.[0]?.message;
                if (!message || typeof message !== 'object') {
                    throw new AiClientError('invalid_response', 'Model service response has no assistant message.');
                }
                const toolCalls = Array.isArray(message.tool_calls)
                    ? message.tool_calls
                          .filter((call: any) => call?.function?.name)
                          .map((call: any) => ({
                              id: typeof call.id === 'string' ? call.id : `call_${call.function.name}`,
                              type: 'function' as const,
                              function: {
                                  name: String(call.function.name),
                                  arguments: typeof call.function.arguments === 'string' ? call.function.arguments : '{}',
                              },
                          }))
                    : undefined;
                return {
                    message: {
                        role: 'assistant',
                        content: typeof message.content === 'string' ? message.content : null,
                        ...(toolCalls?.length ? {tool_calls: toolCalls} : {}),
                    },
                    finishReason: typeof payload.choices[0].finish_reason === 'string' ? payload.choices[0].finish_reason : null,
                    model: typeof payload.model === 'string' ? payload.model : undefined,
                };
            } catch (error) {
                if (error instanceof AiClientError) throw error;
                if (timedOut) throw new AiClientError('timeout', `Model request timed out after ${timeoutMs}ms.`);
                if (isAbortError(error) || signal?.aborted) throw new AiClientError('aborted', 'The request was stopped.');
                throw new AiClientError(
                    'network_error',
                    error instanceof Error ? error.message : 'Model request failed.'
                );
            } finally {
                clearTimeout(timer);
                signal?.removeEventListener('abort', onExternalAbort);
            }
        },
    };
}
