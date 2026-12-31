/**
 * Assemble the editor tools and prompt snapshot for one in-app AI run from the
 * live session. Tool building is delegated to the shared WebMCP assembly so
 * the AI panel and browser-agent registration can never drift apart; the
 * panel rebuilds tools per send so schemas match the active platform.
 */

import type {Session} from '../session';
import type {TWebMcpTool} from '../webmcp/webmcp-envelope';
import {buildCurrentWebMcpTools} from '../webmcp/webmcp-runtime';
import type {AiEditorSnapshot} from './agent-loop';
import {AiToolAdapter} from './tool-adapter';

export function aiMountId(session: Session): string {
    return `ai-${session.id}`;
}

export function createAiSessionTools(session: Session): TWebMcpTool[] {
    return buildCurrentWebMcpTools(session, aiMountId(session));
}

export function createAiToolAdapter(session: Session): AiToolAdapter {
    return new AiToolAdapter(createAiSessionTools(session));
}

export function buildAiEditorSnapshot(session: Session): AiEditorSnapshot {
    const platform = session.state.platform;
    const fonts = [...(session.platforms[platform]?.getFonts?.() ?? []), ...(session.state.customFonts ?? [])].map(
        (font) => font.name
    );
    return {
        platform: platform ?? null,
        displayWidth: session.state.display?.x,
        displayHeight: session.state.display?.y,
        background: session.getPlatformFeatures?.()?.screenBgColor ?? null,
        fonts,
    };
}
