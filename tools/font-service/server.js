/**
 * U8g2 font file service: a tiny cache-on-miss proxy for .c font sources.
 *
 * Clients request fonts from this service instead of the CDN directly.
 * On a cache miss the service fetches the font from the upstream U8g2
 * repository, validates and stores it atomically under the cache dir, and
 * serves it. Only fonts that are actually requested are retained; the
 * retained set is exactly the files in the cache dir and can be inspected
 * (GET /fonts/index.json) or pruned (DELETE /fonts/<symbol>.c).
 *
 * Configuration (environment):
 *   PORT                    listen port (default 8787)
 *   HOST                    listen host (default 0.0.0.0)
 *   FONT_CACHE_DIR          cache directory (default ./cache next to this file)
 *   U8G2_FONT_UPSTREAM      upstream base URL of single_font_files
 *   FONT_SERVICE_TOKEN      required Bearer token for DELETE /fonts/warm
 *                           (unset = management endpoints open, local use only)
 *   U8G2_FONT_TIMEOUT_MS    upstream fetch timeout (default 15000)
 *   U8G2_FONT_MAX_BYTES     max accepted font size (default 5 MiB)
 *
 * Run:  node tools/font-service/server.js    (or `pnpm font-service`)
 */

import {createServer as createHttpServer} from 'node:http';
import {mkdir, readFile, readdir, rename, stat, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

const DEFAULT_UPSTREAM =
    'https://cdn.jsdelivr.net/gh/olikraus/u8g2@master/tools/font/build/single_font_files';
const SYMBOL_RE = /^u8g2_font_[A-Za-z0-9_]+$/;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function validateSymbol(symbol) {
    return typeof symbol === 'string' && SYMBOL_RE.test(symbol);
}

export function createFontService(options = {}) {
    const cacheDir =
        options.cacheDir ??
        process.env.FONT_CACHE_DIR ??
        path.join(path.dirname(fileURLToPath(import.meta.url)), 'cache');
    const upstreamBase = (options.upstreamBase ?? process.env.U8G2_FONT_UPSTREAM ?? DEFAULT_UPSTREAM).replace(
        /\/+$/,
        ''
    );
    const token = options.token ?? process.env.FONT_SERVICE_TOKEN ?? '';
    const envInt = (value, fallback) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    };
    const maxBytes = options.maxBytes ?? envInt(process.env.U8G2_FONT_MAX_BYTES, 5 * 1024 * 1024);
    const timeoutMs = options.timeoutMs ?? envInt(process.env.U8G2_FONT_TIMEOUT_MS, 15000);
    const negativeTtlMs = options.negativeTtlMs ?? 60000;
    const fetchImpl = options.fetchImpl ?? fetch;

    /** symbol -> in-flight upstream fetch promise (request coalescing) */
    const inflight = new Map();
    /** symbol -> timestamp until which upstream 404 is remembered */
    const negative = new Map();
    /** symbol -> last served-at timestamp (ms) */
    const lastAccess = new Map();

    const fileFor = (symbol) => path.join(cacheDir, `${symbol}.c`);

    async function isCached(symbol) {
        try {
            await stat(fileFor(symbol));
            return true;
        } catch {
            return false;
        }
    }

    async function fetchAndStore(symbol) {
        const url = `${upstreamBase}/${symbol}.c`;
        let response;
        try {
            response = await fetchImpl(url, {signal: AbortSignal.timeout(timeoutMs)});
        } catch (e) {
            throw new HttpError(502, `upstream fetch failed for ${symbol}: ${e?.message ?? e}`);
        }
        if (response.status === 404) {
            negative.set(symbol, Date.now() + negativeTtlMs);
            throw new HttpError(404, `font not found upstream: ${symbol}`);
        }
        if (!response.ok) {
            throw new HttpError(502, `upstream returned HTTP ${response.status} for ${symbol}`);
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.byteLength > maxBytes) {
            throw new HttpError(413, `font too large: ${symbol} (${buffer.byteLength} bytes)`);
        }
        const text = buffer.toString('utf-8');
        if (!text.includes('uint8_t') || !text.includes('=')) {
            throw new HttpError(502, `upstream content is not a U8g2 .c font: ${symbol}`);
        }
        await mkdir(cacheDir, {recursive: true});
        const tmpPath = path.join(cacheDir, `${symbol}.c.${process.pid}.${randomUUID()}.tmp`);
        await writeFile(tmpPath, buffer);
        await rename(tmpPath, fileFor(symbol));
        negative.delete(symbol);
    }

    /**
     * Ensure the font is cached, fetching it upstream on a miss.
     * Returns 'hit' when it was already retained, 'miss' when just fetched.
     */
    async function ensureCached(symbol) {
        if (await isCached(symbol)) {
            return 'hit';
        }
        const until = negative.get(symbol);
        if (until && until > Date.now()) {
            throw new HttpError(404, `font not found upstream: ${symbol}`);
        }
        if (!inflight.has(symbol)) {
            inflight.set(
                symbol,
                fetchAndStore(symbol).finally(() => inflight.delete(symbol))
            );
        }
        await inflight.get(symbol);
        return 'miss';
    }

    async function listCachedFonts() {
        let entries = [];
        try {
            entries = await readdir(cacheDir);
        } catch {
            return [];
        }
        const fonts = [];
        for (const entry of entries) {
            if (!entry.endsWith('.c')) {
                continue;
            }
            const symbol = entry.slice(0, -2);
            if (!validateSymbol(symbol)) {
                continue;
            }
            const info = await stat(path.join(cacheDir, entry));
            fonts.push({
                name: entry,
                symbol,
                sizeBytes: info.size,
                cachedAt: info.mtime.toISOString(),
                lastAccessAt: lastAccess.has(symbol) ? new Date(lastAccess.get(symbol)).toISOString() : null,
            });
        }
        fonts.sort((a, b) => a.symbol.localeCompare(b.symbol));
        return fonts;
    }

    function isAuthorized(req) {
        if (!token) {
            return true;
        }
        return req.headers.authorization === `Bearer ${token}`;
    }

    function sendJson(res, status, body) {
        const payload = JSON.stringify(body);
        res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(payload),
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, DELETE, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        });
        res.end(payload);
    }

    function sendError(res, error) {
        const status = error instanceof HttpError ? error.status : 500;
        sendJson(res, status, {error: error?.message ?? String(error)});
    }

    async function readJsonBody(req) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > 64 * 1024) {
                throw new HttpError(413, 'request body too large');
            }
            chunks.push(chunk);
        }
        const text = Buffer.concat(chunks).toString('utf-8');
        return text ? JSON.parse(text) : {};
    }

    /** Parse "/fonts/<segment>" into a validated symbol or throw 400/404. */
    function symbolFromPath(pathname) {
        const match = pathname.match(/^\/fonts\/([^/]+)$/);
        if (!match) {
            return null;
        }
        let segment;
        try {
            segment = decodeURIComponent(match[1]);
        } catch {
            throw new HttpError(400, 'malformed font name');
        }
        if (!segment.endsWith('.c')) {
            throw new HttpError(400, 'font files must be requested as <symbol>.c');
        }
        const symbol = segment.slice(0, -2);
        if (!validateSymbol(symbol)) {
            throw new HttpError(400, `invalid font name: ${segment}`);
        }
        return symbol;
    }

    async function handleFontRequest(req, res, symbol) {
        const cacheState = await ensureCached(symbol);
        const data = await readFile(fileFor(symbol));
        lastAccess.set(symbol, Date.now());
        res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Length': data.byteLength,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Font-Cache': cacheState.toUpperCase(),
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, DELETE, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        });
        res.end(data);
    }

    const server = createHttpServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const pathname = url.pathname;

            if (req.method === 'OPTIONS') {
                sendJson(res, 204, {});
                return;
            }
            if (req.method === 'GET' && pathname === '/healthz') {
                sendJson(res, 200, {ok: true});
                return;
            }
            if (req.method === 'GET' && pathname === '/fonts/index.json') {
                sendJson(res, 200, {fonts: await listCachedFonts()});
                return;
            }

            if (req.method === 'POST' && pathname === '/fonts/warm') {
                if (!isAuthorized(req)) {
                    sendJson(res, 401, {error: 'unauthorized'});
                    return;
                }
                const body = await readJsonBody(req);
                const names = Array.isArray(body.names) ? body.names : [];
                const results = await Promise.all(
                    names.map(async (raw) => {
                        const symbol = typeof raw === 'string' && raw.endsWith('.c') ? raw.slice(0, -2) : raw;
                        if (!validateSymbol(symbol)) {
                            return {symbol: raw, ok: false, error: 'invalid font name'};
                        }
                        try {
                            const cacheState = await ensureCached(symbol);
                            return {symbol, ok: true, cache: cacheState};
                        } catch (e) {
                            return {symbol, ok: false, error: e?.message ?? String(e)};
                        }
                    })
                );
                sendJson(res, 200, {results});
                return;
            }

            const symbol = symbolFromPath(pathname);
            if (symbol) {
                if (req.method === 'GET') {
                    await handleFontRequest(req, res, symbol);
                    return;
                }
                if (req.method === 'DELETE') {
                    if (!isAuthorized(req)) {
                        sendJson(res, 401, {error: 'unauthorized'});
                        return;
                    }
                    try {
                        await unlink(fileFor(symbol));
                    } catch {
                        sendJson(res, 404, {error: `font not retained: ${symbol}`});
                        return;
                    }
                    negative.delete(symbol);
                    lastAccess.delete(symbol);
                    sendJson(res, 200, {deleted: symbol});
                    return;
                }
            }

            sendJson(res, 404, {error: `not found: ${req.method} ${pathname}`});
        } catch (e) {
            sendError(res, e);
        }
    });

    return {server, cacheDir, ensureCached, listCachedFonts};
}

export default createFontService;

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
    const port = Number(process.env.PORT) || 8787;
    const host = process.env.HOST || '0.0.0.0';
    const {server, cacheDir} = createFontService();
    server.listen(port, host, () => {
        console.log(`U8g2 font service listening on http://${host}:${port} (cache: ${cacheDir})`);
    });
}
