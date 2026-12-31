import {describe, expect, it, vi} from 'vitest';
import {
    AI_CONFIG_STORAGE_KEY,
    AiClientError,
    createOpenAiCompatibleClient,
    getAiConfigReadiness,
    loadAiConfig,
    parseAiConfig,
    resolveAiConfig,
    saveAiConfig,
    type AiConfig,
} from './llm-client';

const CONFIG: AiConfig = {
    baseUrl: 'https://example.test/v1/',
    model: 'test-model',
    apiKey: 'secret-key',
    maxSteps: 20,
    useVision: false,
};

function jsonResponse(body: unknown, init: {ok?: boolean; status?: number} = {}): Response {
    return {
        ok: init.ok ?? true,
        status: init.status ?? 200,
        json: async () => body,
        text: async () => JSON.stringify(body),
    } as Response;
}

describe('parseAiConfig', () => {
    it('fills defaults and normalizes values', () => {
        expect(parseAiConfig('{"baseUrl":" https://x.test/v1// ","maxSteps":999}')).toEqual({
            baseUrl: 'https://x.test/v1',
            model: '',
            apiKey: '',
            maxSteps: 50,
            useVision: false,
        });
    });

    it('falls back to defaults for malformed input without throwing', () => {
        expect(parseAiConfig('not json').model).toBe('');
        expect(parseAiConfig(null).maxSteps).toBe(20);
        expect(parseAiConfig({maxSteps: 'nope'}).maxSteps).toBe(20);
    });

    it('deployment defaults only fill blanks', () => {
        const resolved = resolveAiConfig(parseAiConfig({baseUrl: 'https://mine.test/v1'}), {
            baseUrl: 'https://deploy.test/v1',
            model: 'deploy-model',
        });
        expect(resolved.baseUrl).toBe('https://mine.test/v1');
        expect(resolved.model).toBe('deploy-model');
    });
});

describe('config storage', () => {
    it('round-trips through storage and tolerates a missing storage', () => {
        const store = new Map<string, string>();
        const storage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => void store.set(key, value),
        };
        saveAiConfig({...CONFIG, model: 'saved-model'}, storage);
        expect(store.has(AI_CONFIG_STORAGE_KEY)).toBe(true);
        expect(loadAiConfig(storage).model).toBe('saved-model');
        expect(() => loadAiConfig(null)).not.toThrow();
        expect(() => saveAiConfig(CONFIG, null)).not.toThrow();
    });

    it('reports readiness without requiring an API key (local servers)', () => {
        expect(getAiConfigReadiness(parseAiConfig({model: 'm'}))).toBe('ready');
        expect(getAiConfigReadiness(parseAiConfig({}))).toBe('missing_model');
    });
});

describe('createOpenAiCompatibleClient', () => {
    it('posts messages/tools and returns normalized tool calls', async () => {
        const fetchFn = vi.fn(async () =>
            jsonResponse({
                model: 'test-model',
                choices: [
                    {
                        finish_reason: 'tool_calls',
                        message: {
                            role: 'assistant',
                            content: null,
                            tool_calls: [{id: 'c1', type: 'function', function: {name: 'lopaka_list_layers', arguments: '{"a":1}'}}],
                        },
                    },
                ],
            })
        );
        const client = createOpenAiCompatibleClient(CONFIG, fetchFn as unknown as typeof fetch);
        const result = await client.chat({
            messages: [{role: 'user', content: 'hi'}],
            tools: [{type: 'function', function: {name: 'lopaka_list_layers', description: 'list', parameters: {type: 'object'}}}],
        });
        expect(result.finishReason).toBe('tool_calls');
        expect(result.message.tool_calls?.[0].function.name).toBe('lopaka_list_layers');
        const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://example.test/v1/chat/completions');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-key');
        expect(JSON.parse(init.body as string).tool_choice).toBe('auto');
    });

    it('classifies HTTP, malformed, missing-model, and aborted failures', async () => {
        const httpClient = createOpenAiCompatibleClient(
            CONFIG,
            (async () => jsonResponse({error: 'nope'}, {ok: false, status: 401})) as unknown as typeof fetch
        );
        await expect(httpClient.chat({messages: []})).rejects.toMatchObject({code: 'http_error', status: 401});

        const malformed = createOpenAiCompatibleClient(
            CONFIG,
            (async () => jsonResponse({choices: []})) as unknown as typeof fetch
        );
        await expect(malformed.chat({messages: []})).rejects.toBeInstanceOf(AiClientError);
        await expect(malformed.chat({messages: []})).rejects.toMatchObject({code: 'invalid_response'});

        const noModel = createOpenAiCompatibleClient(parseAiConfig({}), (async () => jsonResponse({})) as unknown as typeof fetch);
        await expect(noModel.chat({messages: []})).rejects.toMatchObject({code: 'missing_model'});

        const aborted = createOpenAiCompatibleClient(CONFIG, (async () => jsonResponse({})) as unknown as typeof fetch);
        const controller = new AbortController();
        controller.abort();
        await expect(aborted.chat({messages: [], signal: controller.signal})).rejects.toMatchObject({code: 'aborted'});
    });

    it('omits the Authorization header when no key is configured', async () => {
        const fetchFn = vi.fn(async () =>
            jsonResponse({choices: [{message: {role: 'assistant', content: 'ok'}}]})
        );
        const client = createOpenAiCompatibleClient(
            {...CONFIG, apiKey: ''},
            fetchFn as unknown as typeof fetch
        );
        await client.chat({messages: [{role: 'user', content: 'hi'}]});
        const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
        expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    });
});
