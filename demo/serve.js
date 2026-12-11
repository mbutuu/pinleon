#!/usr/bin/env node
// Demo runner: serves a static demo site (with SPA fallback) and starts pinleon --http-only for it.
//   node demo/serve.js [plain | path/to/folder] [--port 5173]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const pi = args.indexOf('--port');
const site = args.find((a, i) => !a.startsWith('--') && (pi < 0 || i !== pi + 1)) || 'plain';
const port = pi >= 0 ? Number(args[pi + 1]) : 5173;
// a demo name (folder in demo/) or a path to any folder
const dir = fs.existsSync(site) ? path.resolve(site) : path.join(here, site);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let f = path.normalize(path.join(dir, decodeURIComponent(u.pathname)));
    if (!f.startsWith(dir) || f.includes(`${path.sep}.pinleon`)) f = path.join(dir, 'index.html');
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, 'index.html');
    res.writeHead(200, { 'Content-Type': (TYPES[path.extname(f)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  })
  .listen(port, '127.0.0.1', () => console.log(`demo "${site}" on http://localhost:${port}`));

const server = spawn(process.execPath, [path.join(here, '..', 'plugin', 'server', 'index.js'), '--http-only', '--project', dir], { stdio: 'inherit' });
server.on('exit', (code) => {
  console.log(`pinleon server exited (${code})`);
  process.exit(code || 0);
});
const stop = () => { server.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
