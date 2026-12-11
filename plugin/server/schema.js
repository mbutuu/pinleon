// @ts-check
// Validation of notes coming from the widget. Everything is copied field by field into a fresh
// object (no unknown keys survive), length-limited, and redacted again on the server.
import { LIMITS, redactText, redactUrl, redactHtml, stripInvisible } from './security.js';

export class ValidationError extends Error {}

/** @param {unknown} v @param {string} name @param {number} max @param {boolean} [optional] */
function str(v, name, max, optional = false) {
  if (v === undefined || v === null) {
    if (optional) return '';
    throw new ValidationError(`${name} is required`);
  }
  if (typeof v !== 'string') throw new ValidationError(`${name} must be a string`);
  if (v.length > max) throw new ValidationError(`${name} is longer than ${max} characters`);
  return v;
}

/** @param {unknown} v @param {string} name */
function num(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e7) throw new ValidationError(`${name} must be a finite number`);
  return Math.round(v * 1000) / 1000;
}

/** @param {unknown} v @param {string} name */
function obj(v, name) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ValidationError(`${name} must be an object`);
  return /** @type {Record<string, unknown>} */ (v);
}

/** @param {unknown} v @param {string} name */
function rect(v, name) {
  const o = obj(v, name);
  return { x: num(o.x, name + '.x'), y: num(o.y, name + '.y'), w: num(o.w, name + '.w'), h: num(o.h, name + '.h') };
}

/** @param {unknown} v @param {number} max */
function cleanComment(v, max) {
  return stripInvisible(str(v, 'comment', max).replace(/\r\n?/g, '\n')).trim();
}

/**
 * Validate a note sent by the widget.
 * @param {unknown} body
 * @param {string} origin the request's (already allowed) Origin header
 */
export function validateNewNote(body, origin) {
  const b = obj(body, 'body');
  const comment = cleanComment(b.comment, LIMITS.comment);
  if (!comment) throw new ValidationError('comment is empty');

  const p = obj(b.page, 'page');
  const vp = obj(p.viewport, 'page.viewport');
  const sc = p.scroll === undefined ? { x: 0, y: 0 } : obj(p.scroll, 'page.scroll');
  const rawUrl = str(p.url, 'page.url', LIMITS.url);
  if (!/^\/(?![\/\\])/.test(rawUrl)) throw new ValidationError('page.url must be a path on the page origin');
  const page = {
    url: redactUrl(rawUrl),
    origin,
    title: redactText(str(p.title, 'page.title', LIMITS.title, true)),
    viewport: { w: num(vp.w, 'viewport.w'), h: num(vp.h, 'viewport.h'), dpr: vp.dpr === undefined ? 1 : num(vp.dpr, 'viewport.dpr') },
    scroll: { x: num(sc.x, 'scroll.x'), y: num(sc.y, 'scroll.y') },
  };
  const box = rect(b.box, 'box');

  const t = obj(b.target, 'target');
  const altsRaw = t.selectorAlts === undefined ? [] : t.selectorAlts;
  if (!Array.isArray(altsRaw) || altsRaw.length > LIMITS.selectorAlts) throw new ValidationError('target.selectorAlts must be a short array');
  const stylesRaw = t.styles === undefined ? {} : obj(t.styles, 'target.styles');
  const styleKeys = Object.keys(stylesRaw);
  if (styleKeys.length > LIMITS.styleKeys) throw new ValidationError('too many target.styles');
  /** @type {Record<string, string>} */
  const styles = {};
  for (const k of styleKeys) {
    if (!/^[a-z-]{1,40}$/.test(k)) throw new ValidationError('bad style name');
    styles[k] = redactText(str(stylesRaw[k], 'style ' + k, LIMITS.styleValue));
  }
  const a = t.attrs === undefined ? {} : obj(t.attrs, 'target.attrs');
  /** @type {Record<string, string>} */
  const attrs = {};
  for (const k of ['id', 'testid', 'name', 'role', 'ariaLabel', 'type', 'href']) {
    if (a[k] === undefined || a[k] === null || a[k] === '') continue;
    attrs[k] = redactText(str(a[k], 'attrs.' + k, LIMITS.attr));
  }
  if (attrs.href) attrs.href = redactUrl(attrs.href);
  // a sensitive `name` (e.g. "csrf_token") is fine to keep as a name; its value is never captured
  const classesRaw = a.classes === undefined ? [] : a.classes;
  if (!Array.isArray(classesRaw) || classesRaw.length > LIMITS.classes) throw new ValidationError('attrs.classes must be a short array');
  attrs.classes = /** @type {any} */ (classesRaw.map((c, i) => str(c, `classes[${i}]`, 100)));

  const target = {
    selector: str(t.selector, 'target.selector', LIMITS.selector),
    selectorAlts: altsRaw.map((s, i) => str(s, `selectorAlts[${i}]`, LIMITS.selector)),
    tag: str(t.tag, 'target.tag', 40).toLowerCase(),
    text: redactText(str(t.text, 'target.text', LIMITS.text, true)),
    html: redactHtml(str(t.html, 'target.html', LIMITS.html, true)),
    styles,
    rect: rect(t.rect, 'target.rect'),
    boxRelative: rect(t.boxRelative, 'target.boxRelative'),
    attrs,
  };
  if (!/^[a-z][a-z0-9-]*$/.test(target.tag)) throw new ValidationError('target.tag is not a tag name');
  return { comment, page, box, target };
}

/**
 * A user edit from the widget: comment text and/or reopening.
 * @param {unknown} body
 */
export function validateUserPatch(body) {
  const b = obj(body, 'body');
  /** @type {{ comment?: string, status?: string }} */
  const out = {};
  if (b.comment !== undefined) {
    out.comment = cleanComment(b.comment, LIMITS.comment);
    if (!out.comment) throw new ValidationError('comment is empty');
  }
  if (b.status !== undefined) {
    if (b.status !== 'open') throw new ValidationError('the widget can only set status to "open" (reopen)');
    out.status = 'open';
  }
  for (const k of Object.keys(b)) if (k !== 'comment' && k !== 'status') throw new ValidationError(`unknown field ${k}`);
  if (!Object.keys(out).length) throw new ValidationError('nothing to change');
  return out;
}
