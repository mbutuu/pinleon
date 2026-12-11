#!/usr/bin/env node
// @ts-check
// Entry point.
//   (no arguments)   stdio MCP server for Claude Code, plus the HTTP server once the project is set up
//   --http-only      HTTP server alone, so notes can be drawn without a Claude session
//   init             create or update .pinleon/config.json (used by /pinleon:setup)
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NAME, DEFAULT_PORT, resolveProjectDir, loadConfig, configPath, writeJsonAtomic } from './project.js';
import { Store } from './store.js';
import { createHttpServer } from './http.js';
import { isLocalOrigin } from './security.js';

const HELP = `Usage:
  ${NAME} [--project DIR] [--port N]              MCP server on stdio (what Claude Code runs)
  ${NAME} --http-only [--project DIR] [--port N]  only the widget + notes HTTP server
  ${NAME} init [--project DIR] [--port N] [--origin URL]...
                                                   create or update .${NAME}/config.json and print
                                                   the script tag (JSON on stdout)

  --project DIR  default: $CLAUDE_PROJECT_DIR, else the current folder. The nearest ancestor
                 with .${NAME}/config.json, else with .git, is used.
  --port N       default: "port" in config (or $${NAME.toUpperCase()}_PORT)
  --origin URL   with init: also accept this exact non-local origin (e.g. https://app.test)
`;

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ cmd: 'mcp' | 'http' | 'init', project?: string, port?: number, origins: string[] }} */
  const o = { cmd: 'mcp', origins: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--http-only' || a === 'serve') o.cmd = 'http';
    else if (a === 'init') o.cmd = 'init';
    else if (a === '--project') o.project = argv[++i];
    else if (a === '--port') o.port = Number(argv[++i]);
    else if (a === '--origin') o.origins.push(argv[++i]);
    else if (a === '-h' || a === '--help') {
      process.stdout.write(HELP);
      process.exit(0);
    } else {
      process.stderr.write(`${NAME}: unknown argument ${a}\n${HELP}`);
      process.exit(2);
    }
  }
  if (o.port !== undefined && (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535)) {
    process.stderr.write(`${NAME}: --port must be 1-65535\n`);
    process.exit(2);
  }
  return o;
}

/** Logs go to stderr: in MCP mode stdout carries the protocol. */
const log = (/** @type {string} */ msg) => process.stderr.write(`[${NAME}] ${msg}\n`);

/**
 * Owns the project, its store and the HTTP server. In MCP mode it starts lazily: Claude Code
 * starts the plugin's server in every project, and pinleon must not create files or take a
 * port in projects where /pinleon:setup was never run.
 */
export class Runtime {
  /** @param {{ start: string, portOverride?: number, mode: 'mcp' | 'http-only' }} o */
  constructor(o) {
    this.start = o.start;
    this.portOverride = o.portOverride;
    this.mode = o.mode;
    /** @type {'unconfigured' | 'listening' | 'shared' | 'conflict' | 'error'} */
    this.phase = 'unconfigured';
    this.message = '';
    this.projectDir = resolveProjectDir(this.start);
    /** @type {import('./project.js').Config | null} */
    this.config = null;
    /** @type {Store | null} */
    this.store = null;
    /** @type {ReturnType<typeof createHttpServer> | null} */
    this.http = null;
    this.busy = false;
  }

  /** @param {{ create?: boolean }} [opts] */
  async ensure(opts = {}) {
    if (this.busy || this.phase === 'listening') return;
    this.busy = true;
    try {
      if (!this.config) {
        this.projectDir = resolveProjectDir(this.start);
        if (!opts.create && !fs.existsSync(configPath(this.projectDir))) {
          this.phase = 'unconfigured';
          this.message = `${NAME} is not set up in ${this.projectDir}. Run /${NAME}:setup.`;
          return;
        }
        const { config, created, dir } = loadConfig(this.projectDir, { create: !!opts.create });
        if (created) log(`created ${path.join(dir, 'config.json')} (project id ${config.projectId})`);
        const envPort = process.env[`${NAME.toUpperCase()}_PORT`];
        if (this.portOverride !== undefined) config.port = this.portOverride;
        else if (envPort && Number.isInteger(Number(envPort))) config.port = Number(envPort);
        this.config = config;
        this.store = new Store(dir);
        this.store.watch();
      }
      await this.listen();
    } catch (e) {
      this.phase = 'error';
      this.message = /** @type {Error} */ (e).message;
    } finally {
      this.busy = false;
    }
  }

  async listen() {
    const config = /** @type {import('./project.js').Config} */ (this.config);
    const h = createHttpServer({ projectDir: this.projectDir, config, store: /** @type {Store} */ (this.store), mode: this.mode, log });
    const prev = this.phase;
    await new Promise((resolve) => {
      h.server.once('error', async (/** @type {NodeJS.ErrnoException} */ err) => {
        h.closeStreams();
        if (err.code !== 'EADDRINUSE') {
          this.phase = 'error';
          this.message = `HTTP server failed: ${err.message}`;
          return resolve(undefined);
        }
        const other = await probe(config.port);
        const cfg = configPath(this.projectDir);
        if (other && other.name === NAME && other.projectId === config.projectId) {
          this.phase = 'shared';
          this.message = `Port ${config.port} is served by another ${NAME} process for this project (${other.mode}); sharing its notes folder.`;
        } else if (other && other.name === NAME) {
          this.phase = 'conflict';
          this.message = `Port ${config.port} is used by ${NAME} for a DIFFERENT project (${other.projectDir}). The widget in this project (${this.projectDir}) cannot save notes until that stops or you set another "port" in ${cfg} and in the script tag (run /${NAME}:setup).`;
        } else {
          this.phase = 'conflict';
          this.message = `Port ${config.port} is used by another program. Set another "port" in ${cfg} and in the script tag (run /${NAME}:setup).`;
        }
        resolve(undefined);
      });
      h.server.listen(config.port, '127.0.0.1', () => {
        this.http = h;
        this.phase = 'listening';
        this.message = `serving ${this.projectDir} on http://127.0.0.1:${config.port}`;
        resolve(undefined);
      });
    });
    if (this.phase !== prev || this.phase === 'listening') log(this.message);
  }

  scriptTag() {
    if (!this.config) return '';
    return `<script src="http://127.0.0.1:${this.config.port}/widget.js" data-${NAME}-project="${this.config.projectId}"></script>`;
  }

  close() {
    this.http?.closeStreams();
    this.http?.server.close();
    this.store?.close();
  }
}

/** Ask whatever is on the port whether it is pinleon, and for which project. */
function probe(/** @type {number} */ port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: `127.0.0.1:${port}` }, timeout: 1500 }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        if (data.length < 20000) data += c;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

/** @param {number} port */
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/**
 * A per-project default port (4747-4846, from a hash of the folder) so two projects rarely
 * pick the same one, then the next free one.
 * @param {string} projectDir
 */
async function choosePort(projectDir) {
  const h = crypto.createHash('sha256').update(projectDir).digest().readUInt16BE(0);
  const first = DEFAULT_PORT + (h % 100);
  for (let i = 0; i < 100; i++) {
    const p = DEFAULT_PORT + ((first - DEFAULT_PORT + i) % 100);
    if (await portFree(p)) return p;
  }
  return first;
}

/** @param {ReturnType<typeof parseArgs>} args @param {string} start */
async function init(args, start) {
  for (const o of args.origins) {
    if (isLocalOrigin(o)) continue;
    let u;
    try {
      u = new URL(o);
    } catch {
      throw new Error(`--origin ${o} is not a URL`);
    }
    if (u.origin !== o) throw new Error(`--origin must be an origin like https://app.test (no path): got ${o}`);
  }
  const projectDir = resolveProjectDir(start);
  const file = configPath(projectDir);
  const existed = fs.existsSync(file);
  /** @type {any} */
  let raw = {};
  if (existed) {
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      raw = {};
    }
  }
  const port = args.port ?? (Number.isInteger(raw.port) ? raw.port : await choosePort(projectDir));
  const validId = typeof raw.projectId === 'string' && /^[a-z0-9_-]{6,64}$/i.test(raw.projectId);
  const next = {
    projectId: validId ? raw.projectId : undefined,
    port,
    allowedOrigins: [...new Set([...(Array.isArray(raw.allowedOrigins) ? raw.allowedOrigins : []), ...args.origins.filter((o) => !isLocalOrigin(o))])],
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!next.projectId) {
    const { config } = loadConfig(projectDir, { create: true, port });
    next.projectId = config.projectId;
  }
  writeJsonAtomic(file, next);
  const { config } = loadConfig(projectDir); // validates, writes .pinleon/.gitignore
  const out = {
    projectDir,
    configFile: file,
    created: !existed,
    projectId: config.projectId,
    port: config.port,
    allowedOrigins: config.allowedOrigins,
    widgetUrl: `http://127.0.0.1:${config.port}/widget.js`,
    attribute: `data-${NAME}-project`,
    scriptTag: `<script src="http://127.0.0.1:${config.port}/widget.js" data-${NAME}-project="${config.projectId}"></script>`,
    portFreeNow: await portFree(config.port),
  };
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const start = args.project || process.env.CLAUDE_PROJECT_DIR || process.cwd();

  if (args.cmd === 'init') return init(args, start);

  if (args.cmd === 'http') {
    const rt = new Runtime({ start, portOverride: args.port, mode: 'http-only' });
    await rt.ensure({ create: true });
    if (rt.phase === 'shared') process.exit(0);
    if (rt.phase !== 'listening') {
      log(rt.message);
      process.exit(1);
    }
    log(`notes: ${path.join(rt.projectDir, '.' + NAME, 'notes')}`);
    log(`script tag: ${rt.scriptTag()}`);
    const stop = () => {
      rt.close();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    return;
  }

  // MCP mode
  const rt = new Runtime({ start, portOverride: args.port, mode: 'mcp' });
  await rt.ensure();
  // Set up later (by /pinleon:setup in this session), or the port freed by another process:
  // try again in the background.
  const retry = setInterval(() => {
    if (rt.phase !== 'listening') rt.ensure();
  }, 3000);
  retry.unref();
  const { startMcp } = await import('./mcp.js');
  startMcp(rt, log, () => {
    clearInterval(retry);
    rt.close();
    process.exit(0);
  });
}

main().catch((e) => {
  log(`fatal: ${e && e.message ? e.message : e}`);
  process.exit(1);
});
