import {describe, expect, it, vi} from 'vitest';
import type {TWebMcpTool} from '../webmcp/webmcp-envelope';
import {AiToolAdapter, stripAiInternalFields, toAiToolDefinitions} from './tool-adapter';

function fakeTool(overrides: Partial<TWebMcpTool>): TWebMcpTool {
    return {
        name: 'fake_tool',
        description: 'Fake tool',
        inputSchema: {type: 'object', properties: {}, required: []},
        annotations: {readOnlyHint: false},
        execute: () => ({ok: true, data: {}, warnings: []}),
        ...overrides,
    } as TWebMcpTool;
}

describe('stripAiInternalFields', () => {
    it('hides token fields in nested and union branches', () => {
        const schema = {
            anyOf: [
                {type: 'object', properties: {contextId: {type: 'string'}, x: {type: 'number'}}, required: ['contextId', 'x']},
                {type: 'object', properties: {structureToken: {type: 'string'}}, required: ['structureToken']},
            ],
        };
        const stripped = stripAiInternalFields(schema);
        expect(JSON.stringify(stripped)).not.toContain('contextId');
        expect(JSON.stringify(stripped)).not.toContain('structureToken');
        expect(JSON.stringify(stripped)).toContain('"x"');
    });
});

describe('AiToolAdapter', () => {
    it('advertises definitions without internal token fields', () => {
        const tools = [
            fakeTool({
                name: 'lopaka_create_layer',
                inputSchema: {
                    type: 'object',
                    properties: {contextId: {type: 'string'}, type: {type: 'string'}},
                    required: ['contextId', 'type'],
                    additionalProperties: false,
                } as TWebMcpTool['inputSchema'],
            }),
        ];
        const [definition] = toAiToolDefinitions(tools);
        expect(definition.function.name).toBe('lopaka_create_layer');
        expect(JSON.stringify(definition.function.parameters)).not.toContain('contextId');
    });

    it('injects a fresh contextId the model never supplied', async () => {
        const execute = vi.fn(() => ({ok: true, data: {done: true}, warnings: []}));
        const adapter = new AiToolAdapter(
            [
                fakeTool({
                    name: 'create_thing',
                    inputSchema: {
                        type: 'object',
                        properties: {contextId: {type: 'string'}, label: {type: 'string'}},
                        required: ['contextId'],
                    } as TWebMcpTool['inputSchema'],
                    execute,
                }),
            ],
            {refreshContextId: async () => 'ctx:fresh'}
        );
        const result = (await adapter.execute('create_thing', {label: 'a'})) as {ok: boolean};
        expect(result.ok).toBe(true);
        expect(execute).toHaveBeenCalledWith(expect.objectContaining({contextId: 'ctx:fresh', label: 'a'}), undefined);
    });

    it('does not inject tokens into tools whose schema never declared them', async () => {
        const execute = vi.fn(() => ({ok: true, data: {}, warnings: []}));
        const adapter = new AiToolAdapter([fakeTool({name: 'plain', execute})], {
            refreshContextId: async () => 'ctx:unused',
            refreshStructureToken: async () => 'tok:unused',
        });
        await adapter.execute('plain', {q: 1});
        expect(execute).toHaveBeenCalledWith({q: 1}, undefined);
    });

    it('retries once with fresh tokens after a stale rejection', async () => {
        let context = 'ctx:old';
        const execute = vi
            .fn()
            .mockReturnValueOnce({ok: false, error: {code: 'stale_context', message: 'stale'}})
            .mockReturnValue({ok: true, data: {}, contextId: 'ctx:new', warnings: []});
        const adapter = new AiToolAdapter(
            [
                fakeTool({
                    name: 'create_thing',
                    inputSchema: {
                        type: 'object',
                        properties: {contextId: {type: 'string'}},
                        required: ['contextId'],
                    } as TWebMcpTool['inputSchema'],
                    execute,
                }),
            ],
            {
                refreshContextId: async () => {
                    context = 'ctx:new';
                    return context;
                },
            }
        );
        const result = (await adapter.execute('create_thing', {})) as {ok: boolean};
        expect(result.ok).toBe(true);
        expect(execute).toHaveBeenCalledTimes(2);
        expect(execute.mock.calls[1][0]).toEqual({contextId: 'ctx:new'});
    });

    it('surfaces unknown-tool and structured tool errors unchanged', async () => {
        const adapter = new AiToolAdapter([
            fakeTool({
                name: 'broken',
                execute: () => ({ok: false, error: {code: 'invalid_input', message: 'nope', details: {field: 'x'}}}),
            }),
        ]);
        expect(await adapter.execute('missing', {})).toMatchObject({ok: false, error: {code: 'not_found'}});
        expect(await adapter.execute('broken', {})).toMatchObject({ok: false, error: {code: 'invalid_input'}});
    });

    it('refreshes tokens from the live read tools when present', async () => {
        const seen: string[] = [];
        const adapter = new AiToolAdapter([
            fakeTool({
                name: 'lopaka_get_context',
                annotations: {readOnlyHint: true},
                execute: () => ({ok: true, data: {contextId: 'ctx:live'}, contextId: 'ctx:live', warnings: []}),
            }),
            fakeTool({
                name: 'lopaka_list_layers',
                annotations: {readOnlyHint: true},
                execute: () => ({ok: true, data: {layers: []}, contextId: 'ctx:live', structureToken: 'tok:live', warnings: []}),
            }),
            fakeTool({
                name: 'lopaka_reorder_layers',
                inputSchema: {
                    type: 'object',
                    properties: {contextId: {type: 'string'}, structureToken: {type: 'string'}, order: {type: 'array'}},
                    required: ['contextId', 'structureToken'],
                } as TWebMcpTool['inputSchema'],
                execute: (input) => {
                    seen.push(String((input as Record<string, unknown>).contextId));
                    seen.push(String((input as Record<string, unknown>).structureToken));
                    return {ok: true, data: {}, warnings: []};
                },
            }),
        ]);
        await adapter.execute('lopaka_reorder_layers', {order: []});
        expect(seen).toEqual(['ctx:live', 'tok:live']);
    });
});
