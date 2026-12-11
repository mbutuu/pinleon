// @ts-check
// HTTP side: serves widget.js and the notes API on 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME, VERSION } from './project.js';
import { isAllowedHost, isAllowedOrigin, isJsonContentType, LIMITS } from './security.js';
import { validateNewNote, validateUserPatch, ValidationError } from './schema.js';
import { isNoteId } from './store.js';

const WIDGET_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'widget', 'widget.js');
const PROJECT_HEADER = `x-${NAME}-project`;
const MAX_STREAMS = 32;
const MAX_NOTES = 500;

/**
 * @param {{
 *   projectDir: string,
 *   config: import('./project.js').Config,
 *   store: import('./store.js').Store,
 *   mode: string,
 *   log: (msg: string) => void,
 * }} ctx
 */
export function createHttpServer(ctx) {
  const { config, store } = ctx;
  /** @type {Set<http.ServerResponse>} */
  const streams = new Set();
  let version = 0;
  store.on('change', () => {
    version++;
    for (const res of streams) res.write(`data: ${JSON.stringify({ version })}\n\n`);
  });
  const heartbeat = setInterval(() => {
    for (const res of streams) res.write(': ping\n\n');
  }, 25000);
  heartbeat.unref();

  const server = http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    handle(req, res).catch((e) => {
      ctx.log(`request error: ${e && e.stack ? e.stack : e}`);
      if (!res.headersSent) send(res, 500, { error: 'internal_error' });
      else res.end();
    });
  });

  /** @param {http.IncomingMessage} req @param {http.ServerResponse} res */
  async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    // 1. Host: only our own name, so DNS-rebinding pages cannot reach us.
    if (!isAllowedHost(req.headers.host, config.port)) return send(res, 421, { error: 'bad_host' });

    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const origin = /** @type {string | undefined} */ (req.headers.origin);
    const originOk = isAllowedOrigin(origin, config.allowedOrigins);
    const method = req.method || 'GET';

    // The widget script itself may be loaded by any page via <script>: it is public code and
    // grants nothing, because every API call below checks Origin.
    if (url.pathname === '/widget.js' && (method === 'GET' || method === 'HEAD')) {
      let body;
      try {
        body = fs.readFileSync(WIDGET_FILE);
      } catch {
        return send(res, 404, { error: 'widget_missing' });
      }
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length, 'Cross-Origin-Resource-Policy': 'cross-origin' });
      return res.end(method === 'HEAD' ? undefined : body);
    }

    if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not_found' });

    // 2. Origin: a browser always sends it on cross-origin requests and on POST/PATCH/DELETE.
    //    Present and not allowed -> refuse. Writes additionally require it to be present.
    if (origin !== undefined && !originOk) return send(res, 403, { error: 'origin_not_allowed', origin });
    if (originOk) {
      res.setHeader('Access-Control-Allow-Origin', /** @type {string} */ (origin));
      res.setHeader('Vary', 'Origin');
    }

    if (method === 'OPTIONS') {
      if (!originOk) return send(res, 403, { error: 'origin_not_allowed' });
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE');
      res.setHeader('Access-Control-Allow-Headers', `Content-Type, X-${cap(NAME)}-Project`);
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.writeHead(204);
      return res.end();
    }

    const isWrite = method === 'POST' || method === 'PATCH' || method === 'DELETE';
    if (isWrite) {
      if (!originOk) return send(res, 403, { error: 'origin_required' });
      if (method !== 'DELETE' && !isJsonContentType(req.headers['content-type'])) return send(res, 415, { error: 'content_type_must_be_application_json' });
    }

    if (url.pathname === '/api/health' && method === 'GET') {
      return send(res, 200, { ok: true, name: NAME, version: VERSION, projectId: config.projectId, projectName: path.basename(ctx.projectDir), projectDir: ctx.projectDir, mode: ctx.mode });
    }

    // 3. Project: the script tag says which project it belongs to; a server for another
    //    project must not accept its notes.
    const claimed = url.pathname === '/api/events' ? url.searchParams.get('project') : req.headers[PROJECT_HEADER];
    if (!claimed) return send(res, 400, { error: 'project_missing', message: `The script tag needs data-${NAME}-project. Run /${NAME}:setup.` });
    if (claimed !== config.projectId) {
      return send(res, 409, { error: 'wrong_project', message: `Port ${config.port} is serving ${NAME} for "${path.basename(ctx.projectDir)}", not this page's project.`, serverProject: path.basename(ctx.projectDir) });
    }

    if (url.pathname === '/api/events' && method === 'GET') {
      if (streams.size >= MAX_STREAMS) return send(res, 503, { error: 'too_many_streams' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`retry: 2000\ndata: ${JSON.stringify({ version })}\n\n`);
      streams.add(res);
      req.on('close', () => streams.delete(res));
      return;
    }

    if (url.pathname === '/api/notes') {
      if (method === 'GET') return send(res, 200, { projectName: path.basename(ctx.projectDir), notes: store.list().map(publicNote) });
      if (method === 'POST') {
        const body = await readJson(req, res);
        if (body === undefined) return;
        if (store.count() >= MAX_NOTES) return send(res, 429, { error: 'too_many_notes', message: `This project already has ${MAX_NOTES} notes. Delete some first.` });
        let note;
        try {
          note = validateNewNote(body, /** @type {string} */ (origin));
        } catch (e) {
          if (e instanceof ValidationError) return send(res, 400, { error: 'invalid', message: e.message });
          throw e;
        }
        return send(res, 201, { note: publicNote(store.create(note)) });
      }
      return send(res, 405, { error: 'method_not_allowed' });
    }

    const m = url.pathname.match(/^\/api\/notes\/([^/]+)$/);
    if (m) {
      const id = m[1];
      if (!isNoteId(id)) return send(res, 404, { error: 'not_found' });
      if (method === 'GET') {
        const n = store.get(id);
        return n ? send(res, 200, { note: publicNote(n) }) : send(res, 404, { error: 'not_found' });
      }
      if (method === 'PATCH') {
        const body = await readJson(req, res);
        if (body === undefined) return;
        let patch;
        try {
          patch = validateUserPatch(body);
        } catch (e) {
          if (e instanceof ValidationError) return send(res, 400, { error: 'invalid', message: e.message });
          throw e;
        }
        const n = store.update(id, patch, 'user');
        return n ? send(res, 200, { note: publicNote(n) }) : send(res, 404, { error: 'not_found' });
      }
      if (method === 'DELETE') return store.remove(id) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'not_found' });
      return send(res, 405, { error: 'method_not_allowed' });
    }
    return send(res, 404, { error: 'not_found' });
  }

  server.keepAliveTimeout = 5000;
  return {
    server,
    closeStreams() {
      clearInterval(heartbeat);
      for (const res of streams) res.end();
      streams.clear();
    },
  };
}

/** Notes as the widget sees them (all fields; nothing secret is stored). */
function publicNote(/** @type {any} */ n) {
  return n;
}

/** @param {string} s */
function cap(s) {
  return s[0].toUpperCase() + s.slice(1);
}

/**
 * Read a JSON body with a hard size limit. Returns undefined after answering on error.
 * @param {http.IncomingMessage} req @param {http.ServerResponse} res
 */
function readJson(req, res) {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > LIMITS.body) {
      send(res, 413, { error: 'too_large' });
      req.resume();
      return resolve(undefined);
    }
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > LIMITS.body) {
        done = true;
        send(res, 413, { error: 'too_large' }, true);
        req.destroy();
        return resolve(undefined);
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        send(res, 400, { error: 'invalid_json' });
        resolve(undefined);
      }
    });
    req.on('error', () => {
      if (!done) {
        done = true;
        resolve(undefined);
      }
    });
  });
}

/** @param {http.ServerResponse} res @param {number} status @param {unknown} body @param {boolean} [close] */
function send(res, status, body, close = false) {
  if (res.headersSent) return res.end();
  const data = JSON.stringify(body);
  /** @type {Record<string, string | number>} */
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data) };
  if (close) headers.Connection = 'close';
  res.writeHead(status, headers);
  res.end(data);
}
