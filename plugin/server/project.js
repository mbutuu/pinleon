// @ts-check
// Project resolution and config. The working name lives here: change NAME to rename.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const NAME = 'pinleon';
export const VERSION = '0.1.0';
export const DIR_NAME = '.' + NAME;
export const DEFAULT_PORT = 4747;

/**
 * Find the project root for notes.
 * 1. nearest ancestor (inclusive) that already has .pinleon/config.json
 * 2. nearest ancestor with .git
 * 3. the start directory itself
 * Claude Code passes CLAUDE_PROJECT_DIR = the folder `claude` was started in (verified), which
 * may be a subfolder, hence the walk up.
 * @param {string} start
 */
export function resolveProjectDir(start) {
  const s = path.resolve(start);
  const up = (/** @type {(d: string) => boolean} */ test) => {
    let d = s;
    for (;;) {
      if (test(d)) return d;
      const p = path.dirname(d);
      if (p === d) return null;
      d = p;
    }
  };
  return (
    up((d) => fs.existsSync(path.join(d, DIR_NAME, 'config.json'))) ||
    up((d) => fs.existsSync(path.join(d, '.git'))) ||
    s
  );
}

/**
 * @typedef {{ projectId: string, port: number, allowedOrigins: string[] }} Config
 */

export const configPath = (/** @type {string} */ projectDir) => path.join(projectDir, DIR_NAME, 'config.json');

/**
 * Load .pinleon/config.json. With create, write a new one (and .pinleon/.gitignore) if missing.
 * @param {string} projectDir
 * @param {{ create?: boolean, port?: number }} [opts]
 * @returns {{ config: Config, created: boolean, dir: string }}
 */
export function loadConfig(projectDir, opts = {}) {
  const dir = path.join(projectDir, DIR_NAME);
  const file = path.join(dir, 'config.json');
  let created = false;
  /** @type {any} */
  let raw = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`${file} is not valid JSON: ${/** @type {Error} */ (e).message}`);
    }
  } else {
    if (opts.create === false) throw new Error(`${file} does not exist`);
    fs.mkdirSync(dir, { recursive: true });
    raw = { projectId: newProjectId(), port: opts.port || DEFAULT_PORT, allowedOrigins: [] };
    writeJsonAtomic(file, raw);
    created = true;
  }
  const gi = path.join(dir, '.gitignore');
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, '# notes are local to your machine; config.json can be committed\nnotes/\n*.tmp\n');

  if (typeof raw.projectId !== 'string' || !/^[a-z0-9_-]{6,64}$/i.test(raw.projectId)) {
    throw new Error(`${file}: "projectId" is missing or invalid. Run /${NAME}:setup to repair it.`);
  }
  const port = raw.port === undefined ? DEFAULT_PORT : raw.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${file}: "port" must be an integer 1-65535`);
  const allowedOrigins = Array.isArray(raw.allowedOrigins) ? raw.allowedOrigins.filter((o) => typeof o === 'string') : [];
  return { config: { projectId: raw.projectId, port, allowedOrigins }, created, dir };
}

export function newProjectId() {
  return 'p_' + crypto.randomBytes(9).toString('base64url');
}

/**
 * Write JSON via temp file + fsync + rename so readers never see a partial file.
 * @param {string} file
 * @param {unknown} data
 */
export function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 2) + '\n');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}
