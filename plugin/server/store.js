// @ts-check
// Notes storage: one JSON file per note in <project>/.pinleon/notes/, written atomically.
// Several processes (an MCP session and an --http-only server) may share the folder; fs.watch
// tells each of them about the others' writes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { writeJsonAtomic } from './project.js';

export const STATUSES = /** @type {const} */ (['open', 'in_progress', 'fixed', 'rejected']);
const ID_RE = /^n_[a-z0-9]{8}$/;

export function isNoteId(/** @type {unknown} */ id) {
  return typeof id === 'string' && ID_RE.test(id);
}

export class Store extends EventEmitter {
  /** @param {string} pinleonDir the project's .pinleon directory */
  constructor(pinleonDir) {
    super();
    this.dir = path.join(pinleonDir, 'notes');
    fs.mkdirSync(this.dir, { recursive: true });
    /** @type {fs.FSWatcher | null} */
    this.watcher = null;
    /** @type {NodeJS.Timeout | null} */
    this.timer = null;
  }

  watch() {
    if (this.watcher) return;
    try {
      this.watcher = fs.watch(this.dir, (_ev, name) => {
        if (name && String(name).endsWith('.tmp')) return;
        this.changed();
      });
      this.watcher.on('error', () => {});
    } catch {
      // fs.watch unavailable: callers still get events for their own writes
    }
  }

  close() {
    this.watcher?.close();
    this.watcher = null;
  }

  changed() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.emit('change'), 40);
  }

  /** @param {string} id */
  file(id) {
    if (!isNoteId(id)) throw new Error('invalid note id');
    return path.join(this.dir, id + '.json');
  }

  /** @returns {any[]} all readable notes, oldest first */
  list() {
    /** @type {any[]} */
    const out = [];
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0, -5);
      if (!isNoteId(id)) continue;
      const n = this.get(id);
      if (n) out.push(n);
    }
    return out.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  }

  count() {
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json') && isNoteId(f.slice(0, -5))).length;
  }

  /** @param {string} id */
  get(id) {
    if (!isNoteId(id)) return null;
    try {
      const f = this.file(id);
      if (fs.statSync(f).size > 256 * 1024) return null; // not written by us
      const n = JSON.parse(fs.readFileSync(f, 'utf8'));
      return n && n.id === id ? n : null;
    } catch {
      return null;
    }
  }

  /** @param {any} note fields without id/seq/timestamps */
  create(note) {
    let id;
    do id = 'n_' + randomBase36(8);
    while (fs.existsSync(this.file(id)));
    const seq = this.list().reduce((m, n) => Math.max(m, n.seq || 0), 0) + 1;
    const now = new Date().toISOString();
    const full = {
      schema: 1,
      id,
      seq,
      status: 'open',
      comment: note.comment,
      reply: null,
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, by: 'user', status: 'open', reply: null }],
      page: note.page,
      box: note.box,
      target: note.target,
    };
    writeJsonAtomic(this.file(id), full);
    this.changed();
    return full;
  }

  /**
   * @param {string} id
   * @param {{ status?: string, reply?: string | null, comment?: string }} patch
   * @param {'user' | 'claude'} by
   */
  update(id, patch, by) {
    const n = this.get(id);
    if (!n) return null;
    const now = new Date().toISOString();
    if (patch.comment !== undefined) n.comment = patch.comment;
    if (patch.status !== undefined) n.status = patch.status;
    if (patch.reply !== undefined) n.reply = patch.reply;
    n.updatedAt = now;
    if (patch.status !== undefined || patch.reply !== undefined) {
      n.history = (n.history || []).slice(-49);
      n.history.push({ at: now, by, status: n.status, reply: patch.reply === undefined ? null : patch.reply });
    }
    writeJsonAtomic(this.file(id), n);
    this.changed();
    return n;
  }

  /** @param {string} id */
  remove(id) {
    if (!isNoteId(id)) return false;
    try {
      fs.unlinkSync(this.file(id));
      this.changed();
      return true;
    } catch {
      return false;
    }
  }
}

/** @param {number} n */
function randomBase36(n) {
  const bytes = crypto.randomBytes(n);
  let s = '';
  for (const b of bytes) s += (b % 36).toString(36);
  return s;
}
