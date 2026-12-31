import {describe, expect, it, vi} from 'vitest';
import {buildAiSystemPrompt, runAgentTurn, type AiToolExecutor} from './agent-loop';
import {AiClientError, type AiChatResult, type AiMessage, type AiModelClient} from './llm-client';

function reply(content: string | null, toolCalls?: AiChatResult['message']['tool_calls']): AiChatResult {
    return {message: {role: 'assistant', content, ...(toolCalls ? {tool_calls: toolCalls} : {})}, finishReason: toolCalls ? 'tool_calls' : 'stop'};
}

function call(id: string, name: string, args: unknown): NonNullable<AiChatResult['message']['tool_calls']>[number] {
    return {id, type: 'function', function: {name, arguments: typeof args === 'string' ? args : JSON.stringify(args)}};
}

function fakeClient(queue: AiChatResult[]): AiModelClient & {seen: AiMessage[][]} {
    const seen: AiMessage[][] = [];
    return {
        seen,
        async chat({messages}) {
            seen.push(messages);
            const next = queue.shift();
            if (!next) throw new Error('fake client queue exhausted');
            return next;
        },
    };
}

function fakeTools(handlers: Record<string, (args: Record<string, unknown>) => unknown>): AiToolExecutor {
    const mutating = new Set(['lopaka_create_layer', 'lopaka_update_layer']);
    return {
        definitions: () =>
            Object.keys(handlers).map((name) => ({type: 'function' as const, function: {name, parameters: {type: 'object'}}})),
        has: (name) => name in handlers,
        isMutating: (name) => mutating.has(name),
        execute: async (name, args) => {
            const handler = handlers[name];
            if (!handler) return {ok: false, error: {code: 'not_found', message: `no ${name}`}};
            return handler(args);
        },
    };
}

const READ_HANDLERS = {
    lopaka_get_screen_summary: () => ({ok: true, data: {platform: 'u8g2', layerCount: 0}}),
    lopaka_list_layers: () => ({ok: true, data: {layers: []}}),
    lopaka_get_capabilities: () => ({ok: true, data: {layerTypes: []}}),
};

describe('buildAiSystemPrompt', () => {
    it('states coordinate conventions, exclusions, and snapshot facts', () => {
        const prompt = buildAiSystemPrompt({platform: 'u8g2', displayWidth: 128, displayHeight: 64, fonts: ['6x10']});
        expect(prompt).toContain('128x64');
        expect(prompt).toContain('top-left');
        expect(prompt).toContain('never output C++');
        expect(prompt).toContain('Not available');
        expect(prompt).toContain('6x10');
    });
});

describe('runAgentTurn', () => {
    it('preloads state, executes tools serially, and batches history once', async () => {
        const client = fakeClient([
            reply(null, [call('1', 'lopaka_create_layer', {type: 'string', text: 'Temp'})]),
            reply(null, [call('2', 'lopaka_create_layer', {type: 'rect', x: 0, y: 0, width: 10, height: 10})]),
            reply('Done: title and box created.'),
        ]);
        const history = {batchStart: vi.fn(), batchEnd: vi.fn()};
        const created: string[] = [];
        const tools = fakeTools({
            ...READ_HANDLERS,
            lopaka_create_layer: (args) => {
                created.push(String(args.type));
                return {ok: true, data: {layerId: `l${created.length}`}};
            },
        });
        const result = await runAgentTurn({
            client,
            tools,
            userText: 'Make a sensor screen',
            snapshot: {platform: 'u8g2', displayWidth: 128, displayHeight: 64},
            history,
        });
        expect(result.status).toBe('completed');
        expect(result.text).toContain('Done');
        expect(created).toEqual(['string', 'rect']);
        expect(history.batchStart).toHaveBeenCalledTimes(1);
        expect(history.batchEnd).toHaveBeenCalledTimes(1);
        // First model call saw the preloaded editor state.
        expect(JSON.stringify(client.seen[0])).toContain('preloaded reads');
        expect(JSON.stringify(client.seen[0])).toContain('u8g2');
    });

    it('feeds structured tool errors back so the model can self-correct', async () => {
        const client = fakeClient([
            reply(null, [call('1', 'lopaka_create_layer', {type: 'rect', bogus: 1})]),
            reply(null, [call('2', 'lopaka_create_layer', {type: 'rect', x: 1, y: 1, width: 5, height: 5})]),
            reply('Fixed and created.'),
        ]);
        let attempts = 0;
        const tools = fakeTools({
            lopaka_create_layer: () => (++attempts === 1 ? {ok: false, error: {code: 'invalid_input', message: 'Unknown field bogus', details: {field: 'bogus'}}} : {ok: true, data: {}}),
        });
        const result = await runAgentTurn({client, tools, userText: 'box', preloadTools: []});
        expect(result.status).toBe('completed');
        expect(result.toolCalls[0].ok).toBe(false);
        expect(result.toolCalls[1].ok).toBe(true);
        expect(JSON.stringify(client.seen[1])).toContain('Unknown field bogus');
    });

    it('feeds malformed tool arguments back as invalid_input instead of crashing', async () => {
        const client = fakeClient([reply(null, [call('1', 'lopaka_create_layer', '{not json')]), reply('Recovered.')]);
        const history = {batchStart: vi.fn(), batchEnd: vi.fn()};
        const tools = fakeTools({lopaka_create_layer: () => ({ok: true, data: {}})});
        const result = await runAgentTurn({client, tools, userText: 'box', preloadTools: [], history});
        expect(result.status).toBe('completed');
        expect(result.toolCalls[0].ok).toBe(false);
        expect(history.batchStart).not.toHaveBeenCalled();
    });

    it('stops at maxSteps with a tool-free summary round', async () => {
        const client = fakeClient([
            reply(null, [call('1', 'lopaka_create_layer', {type: 'rect'})]),
            reply(null, [call('2', 'lopaka_create_layer', {type: 'rect'})]),
            reply('Did what I could; one box remains.'),
        ]);
        const tools = fakeTools({lopaka_create_layer: () => ({ok: true, data: {}})});
        const result = await runAgentTurn({client, tools, userText: 'many boxes', preloadTools: [], maxSteps: 2});
        expect(result.status).toBe('max_steps');
        expect(result.text).toContain('remains');
        expect(result.toolCalls).toHaveLength(2);
    });

    it('reports aborted runs without throwing', async () => {
        const client = fakeClient([reply('never')]);
        const tools = fakeTools({...READ_HANDLERS});
        const controller = new AbortController();
        controller.abort();
        const result = await runAgentTurn({client, tools, userText: 'hi', signal: controller.signal});
        expect(result.status).toBe('aborted');
        expect(client.seen).toHaveLength(0);
    });

    it('reports model service failures as error status', async () => {
        const client: AiModelClient = {
            async chat() {
                throw new AiClientError('http_error', 'Model service returned HTTP 401', 401);
            },
        };
        const tools = fakeTools({...READ_HANDLERS});
        const result = await runAgentTurn({client, tools, userText: 'hi'});
        expect(result.status).toBe('error');
        expect(result.error).toContain('401');
    });

    it('attaches canvas PNG as an image part only when vision is enabled', async () => {
        const client = fakeClient([
            reply(null, [call('1', 'lopaka_get_canvas_png', {})]),
            reply('Looks good.'),
        ]);
        const tools = fakeTools({lopaka_get_canvas_png: () => ({ok: true, data: {pngDataUrl: 'data:image/png;base64,AAA', width: 128, height: 64}})});
        const result = await runAgentTurn({client, tools, userText: 'check', preloadTools: [], useVision: true});
        expect(result.status).toBe('completed');
        const secondCallMessages = JSON.stringify(client.seen[1]);
        expect(secondCallMessages).toContain('image_url');
        expect(secondCallMessages).toContain('omitted from text result');
    });
});
