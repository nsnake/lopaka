/**
 * Adapter between the editor's WebMCP tool definitions and an LLM tool loop.
 *
 * WebMCP tools expect the caller to manage `contextId`/`structureToken`
 * anti-stale tokens. Inside the app that bookkeeping belongs to the adapter:
 * the advertised schemas hide both fields, and each call injects fresh values
 * (read back from the read tools), retrying once after a stale rejection so a
 * platform/display change or an interleaved edit does not surface as a model
 * failure. Tool semantics, validation, and results are untouched.
 */

import type {TWebMcpTool} from '../webmcp/webmcp-envelope';
import type {AiToolDefinition} from './llm-client';

export const AI_INTERNAL_TOOL_FIELDS = ['contextId', 'structureToken'] as const;

export type AiToolAdapterHooks = {
    /** Overrides for tests/hosts; defaults read the live `lopaka_get_*` tools. */
    refreshContextId?: (signal?: AbortSignal) => Promise<string | undefined>;
    refreshStructureToken?: (signal?: AbortSignal) => Promise<string | undefined>;
};

export type AiToolExecution = {
    name: string;
    args: Record<string, unknown>;
    result: unknown;
    mutating: boolean;
};

function isRecord(value: unknown): value is Record<string, any> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Deep-clone a JSON schema with the adapter-managed token fields removed everywhere. */
export function stripAiInternalFields(schema: unknown): Record<string, unknown> {
    if (!isRecord(schema)) return {type: 'object', properties: {}};
    const clone = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(clone);
        if (!isRecord(node)) return node;
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(node)) {
            if (key === 'properties' && isRecord(value)) {
                const props: Record<string, unknown> = {};
                for (const [prop, propSchema] of Object.entries(value)) {
                    if ((AI_INTERNAL_TOOL_FIELDS as readonly string[]).includes(prop)) continue;
                    props[prop] = clone(propSchema);
                }
                out[key] = props;
            } else if (key === 'required' && Array.isArray(value)) {
                out[key] = value.filter((entry) => !(AI_INTERNAL_TOOL_FIELDS as readonly string[]).includes(String(entry)));
            } else {
                out[key] = clone(value);
            }
        }
        return out;
    };
    return clone(schema) as Record<string, unknown>;
}

function schemaDeclaresField(schema: unknown, field: string): boolean {
    if (Array.isArray(schema)) return schema.some((entry) => schemaDeclaresField(entry, field));
    if (!isRecord(schema)) return false;
    if (isRecord(schema.properties) && field in schema.properties) return true;
    return Object.values(schema).some((value) => schemaDeclaresField(value, field));
}

export function isMutatingAiTool(tool: TWebMcpTool): boolean {
    return tool.mutating ?? !tool.annotations.readOnlyHint;
}

export function toAiToolDefinitions(tools: readonly TWebMcpTool[]): AiToolDefinition[] {
    return tools.map((tool) => ({
        type: 'function',
        function: {
            name: tool.name,
            description: tool.description,
            parameters: stripAiInternalFields(tool.inputSchema),
        },
    }));
}

function resultMeta(result: unknown): {contextId?: string; structureToken?: string; errorCode?: string} {
    if (!isRecord(result)) return {};
    const data = isRecord(result.data) ? result.data : {};
    return {
        contextId:
            (typeof result.contextId === 'string' ? result.contextId : undefined) ??
            (typeof data.contextId === 'string' ? data.contextId : undefined),
        structureToken:
            (typeof result.structureToken === 'string' ? result.structureToken : undefined) ??
            (typeof data.structureToken === 'string' ? data.structureToken : undefined),
        errorCode: isRecord(result.error) && typeof result.error.code === 'string' ? result.error.code : undefined,
    };
}

export class AiToolAdapter {
    private readonly toolsByName = new Map<string, TWebMcpTool>();
    private cachedContextId: string | undefined;
    private cachedStructureToken: string | undefined;

    constructor(
        tools: readonly TWebMcpTool[],
        private readonly hooks: AiToolAdapterHooks = {}
    ) {
        tools.forEach((tool) => this.toolsByName.set(tool.name, tool));
    }

    definitions(): AiToolDefinition[] {
        return toAiToolDefinitions([...this.toolsByName.values()]);
    }

    has(name: string): boolean {
        return this.toolsByName.has(name);
    }

    toolNames(): string[] {
        return [...this.toolsByName.keys()];
    }

    isMutating(name: string): boolean {
        const tool = this.toolsByName.get(name);
        return tool ? isMutatingAiTool(tool) : false;
    }

    private async callTool(name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
        const tool = this.toolsByName.get(name);
        if (!tool) return undefined;
        const result = await tool.execute(input, signal ? {signal} : undefined);
        this.remember(result);
        return result;
    }

    private remember(result: unknown): void {
        const meta = resultMeta(result);
        if (meta.contextId) this.cachedContextId = meta.contextId;
        if (meta.structureToken) this.cachedStructureToken = meta.structureToken;
    }

    private async freshContextId(signal?: AbortSignal): Promise<string | undefined> {
        if (this.hooks.refreshContextId) {
            const fresh = await this.hooks.refreshContextId(signal);
            if (fresh) this.cachedContextId = fresh;
            return fresh ?? this.cachedContextId;
        }
        if (this.toolsByName.has('lopaka_get_context')) {
            const result = await this.callTool('lopaka_get_context', {}, signal);
            return resultMeta(result).contextId ?? this.cachedContextId;
        }
        return this.cachedContextId;
    }

    private async freshStructureToken(signal?: AbortSignal): Promise<string | undefined> {
        if (this.hooks.refreshStructureToken) {
            const fresh = await this.hooks.refreshStructureToken(signal);
            if (fresh) this.cachedStructureToken = fresh;
            return fresh ?? this.cachedStructureToken;
        }
        if (this.toolsByName.has('lopaka_list_layers')) {
            const result = await this.callTool('lopaka_list_layers', {}, signal);
            return resultMeta(result).structureToken ?? this.cachedStructureToken;
        }
        return this.cachedStructureToken;
    }

    private async withFreshTokens(
        name: string,
        args: Record<string, unknown>,
        signal?: AbortSignal
    ): Promise<Record<string, unknown>> {
        const tool = this.toolsByName.get(name)!;
        const next: Record<string, unknown> = {...args};
        const isContextTool = name === 'lopaka_get_context';
        const isListTool = name === 'lopaka_list_layers';
        if (!isContextTool && schemaDeclaresField(tool.inputSchema, 'contextId')) {
            const contextId = await this.freshContextId(signal);
            if (contextId) next.contextId = contextId;
        }
        if (!isListTool && schemaDeclaresField(tool.inputSchema, 'structureToken')) {
            const structureToken = await this.freshStructureToken(signal);
            if (structureToken) next.structureToken = structureToken;
        }
        return next;
    }

    invalidateCache(): void {
        this.cachedContextId = undefined;
        this.cachedStructureToken = undefined;
    }

    async execute(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
        const tool = this.toolsByName.get(name);
        if (!tool) {
            return {
                ok: false,
                error: {code: 'not_found', message: `No Lopaka tool named "${name}" is available.`},
            };
        }
        const cleanArgs = isRecord(args) ? args : {};
        let input = await this.withFreshTokens(name, cleanArgs, signal);
        let result = await tool.execute(input, signal ? {signal} : undefined);
        this.remember(result);

        const errorCode = resultMeta(result).errorCode;
        if (errorCode === 'stale_context' || errorCode === 'stale_layer_state') {
            this.invalidateCache();
            input = await this.withFreshTokens(name, cleanArgs, signal);
            result = await tool.execute(input, signal ? {signal} : undefined);
            this.remember(result);
        }
        return result;
    }
}
