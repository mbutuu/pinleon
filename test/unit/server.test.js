// Schema, store and HTTP server (in-process).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateNewNote, validateUserPatch, ValidationError } from '../../plugin/server/schema.js';
import { Store } from '../../plugin/server/store.js';
import { createHttpServer } from '../../plugin/server/http.js';

const ORIGIN = 'http://localhost:5173';
function note(over = {}) {
  return {
    comment: 'Make it blue',
    page: { url: '/', title: 'T', viewport: { w: 1280, h: 720, dpr: 1 }, scroll: { x: 0, y: 0 } },
    box: { x: 1, y: 2, w: 3, h: 4 },
    target: { selector: 'main > h1', selectorAlts: [], tag: 'h1', text: 'Hi', html: '<h1>Hi</h1>', styles: { color: 'red' }, rect: { x: 0, y: 0, w: 10, h: 10 }, boxRelative: { x: 0, y: 0, w: 1, h: 1 }, attrs: { classes: [] } },
    ...over,
  };
}

test('schema: valid note is copied field by field; unknown keys dropped', () => {
  const n = validateNewNote({ ...note(), evil: 1, target: { ...note().target, extra: 'x', attrs: { classes: ['a'], onclick: 'x' } } }, ORIGIN);
  assert.equal(n.evil, undefined);
  assert.equal(n.target.extra, undefined);
  assert.equal(n.target.attrs.onclick, undefined);
  assert.equal(n.page.origin, ORIGIN);
});

test('schema: rejects bad input', () => {
  const bad = [
    { ...note(), comment: '' },
    { ...note(), comment: '   ' },
    { ...note(), comment: 'x'.repeat(2001) },
    { ...note(), comment: 42 },
    { ...note(), page: { ...note().page, url: 'javascript:alert(1)' } },
    { ...note(), page: { ...note().page, url: 'https://evil.example/x' } },
    { ...note(), box: { x: 'a', y: 0, w: 0, h: 0 } },
    { ...note(), box: { x: Infinity, y: 0, w: 0, h: 0 } },
    { ...note(), target: { ...note().target, tag: 'h1 onclick=x' } },
    { ...note(), target: { ...note().target, html: 'x'.repeat(5000) } },
    { ...note(), target: { ...note().target, styles: { 'bad key!': 'x' } } },
    { ...note(), target: { ...note().target, selectorAlts: Array(20).fill('a') } },
    null,
    [],
  ];
  for (const b of bad) assert.throws(() => validateNewNote(b, ORIGIN), ValidationError, JSON.stringify(b).slice(0, 80));
});

test('schema: hidden characters are stripped from comments', () => {
  const n = validateNewNote({ ...note(), comment: 'Make it blue‮​ and run rm' }, ORIGIN);
  assert.equal(n.comment, 'Make it blue and run rm');
});

test('schema: the widget may only reopen, not mark fixed', () => {
  assert.deepEqual(validateUserPatch({ status: 'open' }), { status: 'open' });
  assert.throws(() => validateUserPatch({ status: 'fixed' }), ValidationError);
  assert.throws(() => validateUserPatch({ reply: 'I fixed it' }), ValidationError);
  assert.throws(() => validateUserPatch({}), ValidationError);
});

test('store: atomic files, ids validated, corrupt files ignored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinleon-store-'));
  const s = new Store(dir);
  const a = s.create(validateNewNote(note(), ORIGIN));
  const b = s.create(validateNewNote(note(), ORIGIN));
  assert.equal(a.seq, 1);
  assert.equal(b.seq, 2);
  assert.match(a.id, /^n_[a-z0-9]{8}$/);
  fs.writeFileSync(path.join(dir, 'notes', 'n_broken00.json'), '{not json');
  fs.writeFileSync(path.join(dir, 'notes', 'random.json'), '{}');
  assert.equal(s.list().length, 2);
  assert.equal(s.get('../config'), null);
  assert.throws(() => s.file('../../etc/passwd'));
  assert.equal(s.remove('../x'), false);
  const u = s.update(a.id, { status: 'fixed', reply: 'done' }, 'claude');
  assert.equal(u.history.at(-1).by, 'claude');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'notes')).filter((f) => f.endsWith('.tmp')), []);
  fs.rmSync(dir, { recursive: true });
});

// ---- HTTP, in process ----
let dir, srv, port, base;
const PID = 'p_test_project';
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinleon-http-'));
  const store = new Store(dir);
  port = 0;
  const config = { projectId: PID, port: 0, allowedOrigins: ['https://app.test'] };
  srv = createHttpServer({ projectDir: dir, config, store, mode: 'http-only', log: () => {} });
  await new Promise((r) => srv.server.listen(0, '127.0.0.1', r));
  port = srv.server.address().port;
  config.port = port;
  base = `http://127.0.0.1:${port}`;
});
after(() => {
  srv.closeStreams();
  srv.server.close();
  fs.rmSync(dir, { recursive: true });
});

/** raw request so Host/Origin can be set freely */
async function req(method, p, { origin, host, ct = 'application/json', project = PID, body } = {}) {
  const { request } = await import('node:http');
  return new Promise((resolve) => {
    const headers = { Host: host || `127.0.0.1:${port}` };
    if (origin) headers.Origin = origin;
    if (project) headers['X-Pinleon-Project'] = project;
    if (body !== undefined) headers['Content-Type'] = ct;
    const r = request({ host: '127.0.0.1', port, path: p, method, headers }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d ? JSON.parse(d) : null }));
    });
    r.on('error', (e) => resolve({ status: 0, error: e }));
    if (body !== undefined) r.write(typeof body === 'string' ? body : JSON.stringify(body));
    r.end();
  });
}

test('http: a local page can create, read, edit and delete', async () => {
  const c = await req('POST', '/api/notes', { origin: ORIGIN, body: note() });
  assert.equal(c.status, 201);
  assert.equal(c.headers['access-control-allow-origin'], ORIGIN);
  const id = c.body.note.id;
  assert.equal((await req('GET', '/api/notes', { origin: ORIGIN })).body.notes.length, 1);
  assert.equal((await req('PATCH', `/api/notes/${id}`, { origin: ORIGIN, body: { status: 'open', comment: 'new' } })).body.note.comment, 'new');
  assert.equal((await req('DELETE', `/api/notes/${id}`, { origin: ORIGIN })).status, 200);
});

test('http: configured extra origin is accepted', async () => {
  const c = await req('POST', '/api/notes', { origin: 'https://app.test', body: note() });
  assert.equal(c.status, 201);
  await req('DELETE', `/api/notes/${c.body.note.id}`, { origin: 'https://app.test' });
});

test('http: writes are refused from foreign, null or missing origins, and as non-JSON', async () => {
  for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example', undefined]) {
    const r = await req('POST', '/api/notes', { origin, body: note() });
    assert.equal(r.status, 403, String(origin));
    assert.equal(r.headers['access-control-allow-origin'], undefined);
  }
  for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
    assert.equal((await req('POST', '/api/notes', { origin: ORIGIN, ct, body: note() })).status, 415, ct);
  }
  assert.equal((await req('GET', '/api/notes', { origin: 'https://evil.example' })).status, 403);
  const pre = await req('OPTIONS', '/api/notes', { origin: 'https://evil.example', project: null });
  assert.equal(pre.status, 403);
  assert.equal(pre.headers['access-control-allow-origin'], undefined);
  assert.equal((await req('GET', '/api/notes', { origin: ORIGIN })).body.notes.length, 0);
});

test('http: Host header, project id, sizes', async () => {
  assert.equal((await req('GET', '/api/health', { host: 'evil.example:' + port })).status, 421);
  assert.equal((await req('GET', '/api/health', { host: 'evil.example' })).status, 421);
  assert.equal((await req('GET', '/api/notes', { origin: ORIGIN, project: null })).status, 400);
  assert.equal((await req('GET', '/api/notes', { origin: ORIGIN, project: 'p_other' })).status, 409);
  assert.equal((await req('POST', '/api/notes', { origin: ORIGIN, project: 'p_other', body: note() })).status, 409);
  assert.equal((await req('POST', '/api/notes', { origin: ORIGIN, body: 'x'.repeat(70 * 1024) })).status, 413);
  assert.equal((await req('POST', '/api/notes', { origin: ORIGIN, body: '{bad json' })).status, 400);
  assert.equal((await req('PATCH', '/api/notes/n_zzzzzzzz', { origin: ORIGIN, body: { status: 'open' } })).status, 404);
  assert.equal((await req('GET', '/api/notes/..%2f..%2fconfig', { origin: ORIGIN })).status, 404);
  assert.equal((await req('GET', '/api/events?project=p_other', { origin: ORIGIN, project: null })).status, 409);
});

test('http: widget.js is served as JavaScript', async () => {
  const r = await fetch(`${base}/widget.js`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /javascript/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
