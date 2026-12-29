import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {createFontService} from './server.js';

const FAKE_FONT = (symbol: string) =>
    `const uint8_t ${symbol}[4] U8G2_FONT_SECTION("${symbol}") = "\\1\\2\\3\\4";\n`;

interface Reply {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
}

function request(port: number, method: string, urlPath: string, body?: string, headers: Record<string, string> = {}): Promise<Reply> {
    return new Promise((resolve, reject) => {
        const payload = body ? Buffer.from(body) : null;
        const req = http.request(
            {host: '127.0.0.1', port, path: urlPath, method, agent: false, headers},
            (res) => {
                const chunks: Buffer[] = [];
                res.on('data', (chunk) => chunks.push(chunk as Buffer));
                res.on('end', () =>
                    resolve({status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf-8')})
                );
            }
        );
        req.on('error', reject);
        if (payload) {
            req.write(payload);
        }
        req.end();
    });
}

describe('font service', () => {
    let server: http.Server;
    let port: number;
    let cacheDir: string;
    let upstreamCalls: string[] = [];

    const callsFor = (symbol: string) => upstreamCalls.filter((u) => u.includes(symbol)).length;

    beforeAll(async () => {
        cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lopaka-font-service-'));
        const fakeFetch = async (url: string) => {
            upstreamCalls.push(url);
            const symbol = path.basename(url).replace(/\.c$/, '');
            if (symbol.includes('missing')) {
                return {ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0)};
            }
            const bytes = new TextEncoder().encode(FAKE_FONT(symbol)).buffer;
            return {ok: true, status: 200, arrayBuffer: async () => bytes};
        };
        const service = createFontService({cacheDir, token: 'secret-token', fetchImpl: fakeFetch as any});
        server = service.server;
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        port = (server.address() as any).port;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        fs.rmSync(cacheDir, {recursive: true, force: true});
    });

    it('fetches from upstream on a miss, retains the file, then serves hits', async () => {
        const symbol = 'u8g2_font_alpha';
        const first = await request(port, 'GET', `/fonts/${symbol}.c`);
        expect(first.status).toBe(200);
        expect(first.headers['x-font-cache']).toBe('MISS');
        expect(first.body).toContain('uint8_t');
        expect(fs.existsSync(path.join(cacheDir, `${symbol}.c`))).toBe(true);
        expect(callsFor(symbol)).toBe(1);

        const second = await request(port, 'GET', `/fonts/${symbol}.c`);
        expect(second.status).toBe(200);
        expect(second.headers['x-font-cache']).toBe('HIT');
        expect(callsFor(symbol)).toBe(1);
    });

    it('rejects invalid font names instead of proxying arbitrary paths', async () => {
        expect((await request(port, 'GET', '/fonts/notfont.c')).status).toBe(400);
        expect((await request(port, 'GET', '/fonts/u8g2_font_ok.txt')).status).toBe(400);
        expect((await request(port, 'GET', '/fonts/u8g2_font_bad%2F..%2Fx.c')).status).toBe(400);
        expect(upstreamCalls.some((u) => u.includes('..'))).toBe(false);
    });

    it('negative-caches upstream 404s', async () => {
        const symbol = 'u8g2_font_missing_one';
        expect((await request(port, 'GET', `/fonts/${symbol}.c`)).status).toBe(404);
        expect((await request(port, 'GET', `/fonts/${symbol}.c`)).status).toBe(404);
        expect(callsFor(symbol)).toBe(1);
    });

    it('lists retained fonts in the index', async () => {
        const reply = await request(port, 'GET', '/fonts/index.json');
        expect(reply.status).toBe(200);
        const {fonts} = JSON.parse(reply.body);
        const symbols = fonts.map((f: any) => f.symbol);
        expect(symbols).toContain('u8g2_font_alpha');
        expect(symbols).not.toContain('u8g2_font_missing_one');
        const alpha = fonts.find((f: any) => f.symbol === 'u8g2_font_alpha');
        expect(alpha.sizeBytes).toBeGreaterThan(0);
        expect(alpha.cachedAt).toBeTruthy();
    });

    it('requires the token for DELETE and re-fetches after deletion', async () => {
        const symbol = 'u8g2_font_delta';
        await request(port, 'GET', `/fonts/${symbol}.c`);
        expect(callsFor(symbol)).toBe(1);

        expect((await request(port, 'DELETE', `/fonts/${symbol}.c`)).status).toBe(401);

        const deleted = await request(port, 'DELETE', `/fonts/${symbol}.c`, undefined, {
            Authorization: 'Bearer secret-token',
        });
        expect(deleted.status).toBe(200);
        expect(fs.existsSync(path.join(cacheDir, `${symbol}.c`))).toBe(false);

        const again = await request(port, 'GET', `/fonts/${symbol}.c`);
        expect(again.status).toBe(200);
        expect(again.headers['x-font-cache']).toBe('MISS');
        expect(callsFor(symbol)).toBe(2);
    });

    it('warms fonts on demand with the token', async () => {
        const denied = await request(
            port,
            'POST',
            '/fonts/warm',
            JSON.stringify({names: ['u8g2_font_warm1']}),
            {'Content-Type': 'application/json'}
        );
        expect(denied.status).toBe(401);

        const symbol = 'u8g2_font_warm1';
        const warmed = await request(
            port,
            'POST',
            '/fonts/warm',
            JSON.stringify({names: [symbol, 'bogus']}),
            {'Content-Type': 'application/json', Authorization: 'Bearer secret-token'}
        );
        expect(warmed.status).toBe(200);
        const {results} = JSON.parse(warmed.body);
        expect(results).toEqual([
            {symbol, ok: true, cache: 'miss'},
            {symbol: 'bogus', ok: false, error: 'invalid font name'},
        ]);

        const after = await request(port, 'GET', `/fonts/${symbol}.c`);
        expect(after.headers['x-font-cache']).toBe('HIT');
        expect(callsFor(symbol)).toBe(1);
    });
});
