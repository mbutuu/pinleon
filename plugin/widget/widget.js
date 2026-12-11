/* pinleon widget: visual notes for Claude Code. Development only; served by the local pinleon server.
 * Everything lives in a Shadow DOM. Captures no form values. */
(() => {
  'use strict';
  const NAME = 'pinleon';
  const W = window;
  const D = document;
  const FLAG = '__' + NAME + 'Loaded';
  if (W[FLAG]) return;
  W[FLAG] = true;

  const script = D.currentScript || D.querySelector(`script[data-${NAME}-project]`);
  if (!script || !script.src) return;
  const BASE = new URL(script.src, location.href).origin;
  const PROJECT = script.getAttribute(`data-${NAME}-project`) || '';
  const HEADER = 'X-' + NAME[0].toUpperCase() + NAME.slice(1) + '-Project';

  const STATUS = {
    open: { label: 'Open', c: '#b45309' },
    in_progress: { label: 'In progress', c: '#1d4ed8' },
    fixed: { label: 'Fixed', c: '#15803d' },
    rejected: { label: 'Rejected', c: '#57606a' },
  };
  const st = (s) => STATUS[s] || STATUS.open;

  // ---------- small helpers ----------
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(NAME + ':' + k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(NAME + ':' + k, JSON.stringify(v)); } catch {} },
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  function h(tag, props, ...kids) {
    const el = D.createElement(tag);
    for (const k in props || {}) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'html') el.innerHTML = v; // only used for our own static SVG
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  }
  const esc = (s) => (W.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, (c) => '\\' + c));
  function qsa(sel) { try { return D.querySelectorAll(sel); } catch { return []; } }

  // Original chameleon drawing. --b is the body colour, so pins can change colour with status.
  const CHAMELEON = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <path d="M6 54h52" stroke="#8a5a2b" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M15 43c-7 1-10 6-8 10 2 4 9 3 9-1 0-3-4-3-4-1" fill="none" stroke="var(--b,#3a9d4f)" stroke-width="4.5" stroke-linecap="round"/>
  <path d="M12 40c0-11 9-19 21-19 5 0 8-3 12-7 3 5 10 9 11 17 1 8-5 13-13 13H21c-6 0-9-1-9-4z" fill="var(--b,#3a9d4f)"/>
  <path d="M19 32c3-4 6-4 8 0m2-2c3-4 6-4 8 0" stroke="#fff" stroke-opacity=".45" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M22 44l-2 9m17-9 2 9" stroke="var(--b,#3a9d4f)" stroke-width="4" stroke-linecap="round"/>
  <path d="M22 44l-2 9m17-9 2 9" stroke="#000" stroke-opacity=".2" stroke-width="4" stroke-linecap="round"/>
  <circle cx="46" cy="28" r="6.5" fill="var(--b,#3a9d4f)" stroke="#000" stroke-opacity=".18" stroke-width="1.5"/>
  <circle cx="47.5" cy="28" r="3.3" fill="#fff"/><circle cx="48.6" cy="28" r="1.7" fill="#1b1f23"/>
  <path d="M47.5 38.3c3 0 5-.9 6.6-2.6" stroke="#000" stroke-opacity=".35" stroke-width="1.5" fill="none" stroke-linecap="round"/>
</svg>`;

  // ---------- capture: what describes the target element (never form values) ----------
  const SENSITIVE = /(token|secret|passw|pwd|api[-_]?key|apikey|csrf|xsrf|nonce|auth|session|cookie|credential|signature|sig$|^code$|^key$)/i;
  const TOKEN_RES = [
    /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g,
    /\b(?:sk|pk|rk)[-_](?:live|test)?[-_]?[A-Za-z0-9]{16,}\b/g,
    /\b(?:ghp|gho|ghu|ghs|github_pat|xox[abpr]|glpat)[-_][A-Za-z0-9_-]{16,}\b/g,
    /\bAKIA[0-9A-Z]{16}\b/g,
    /\b[a-f0-9]{32,}\b/gi,
    /(?<![A-Za-z0-9+_-])(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[A-Z])(?=[A-Za-z0-9+_-]*[a-z])[A-Za-z0-9+_-]{32,}={0,2}/g,
  ];
  const redactText = (s) => TOKEN_RES.reduce((a, re) => a.replace(re, '[redacted]'), s || '');
  function redactUrl(u) {
    let x;
    try { x = new URL(u, location.href); } catch { return ''; }
    for (const k of [...x.searchParams.keys()]) if (SENSITIVE.test(k)) x.searchParams.set(k, '[redacted]');
    const hash = x.hash.replace(/([#&?;])([^=&#]+)=([^&#]*)/g, (m, s, k) => (SENSITIVE.test(k) ? `${s}${k}=[redacted]` : m));
    const rel = x.origin === location.origin ? x.pathname + x.search + hash : x.origin + x.pathname + x.search + hash;
    return redactText(rel);
  }
  const NO_TEXT = 'textarea,select,option,input,script,style,noscript,template,[contenteditable]:not([contenteditable="false"])';
  function visibleText(el, max = 300) {
    if (el.matches && el.matches(NO_TEXT)) return '';
    if (el.closest && el.closest('[contenteditable]:not([contenteditable="false"])')) return '';
    let out = '';
    const tw = D.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n && out.length < max * 2; n = tw.nextNode()) {
      const p = n.parentElement;
      if (!p || p.closest(NO_TEXT)) continue;
      out += ' ' + n.nodeValue;
    }
    return redactText(norm(out)).slice(0, max);
  }
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED']);
  function cleanClone(node, depth, maxDepth) {
    for (const c of [...node.childNodes]) {
      if (c.nodeType === 8) c.remove();
      else if (c.nodeType === 3) {
        const t = c.nodeValue;
        c.nodeValue = redactText(t.length > 120 ? t.slice(0, 120) + '…' : t);
      } else if (c.nodeType === 1) {
        if (DROP_TAGS.has(c.tagName)) c.remove();
        else cleanEl(c, depth + 1, maxDepth);
      }
    }
  }
  function cleanEl(el, depth, maxDepth) {
    const tag = el.tagName;
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n === 'value' || n === 'checked' || n === 'selected' || n === 'srcdoc' || n.startsWith('on') || SENSITIVE.test(n)) el.removeAttribute(a.name);
      else if (n === 'href' || n === 'src' || n === 'action' || n === 'poster') el.setAttribute(a.name, a.value.startsWith('data:') ? 'data:…' : redactUrl(a.value));
      else if (n === 'srcset') el.removeAttribute(a.name);
      else if (a.value.length > 200) el.setAttribute(a.name, redactText(a.value.slice(0, 200)) + '…');
      else el.setAttribute(a.name, redactText(a.value));
    }
    const editable = el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false';
    if (tag === 'TEXTAREA' || tag === 'SELECT' || editable || tag === 'svg' || tag === 'SVG') {
      el.replaceChildren();
      return;
    }
    if (depth >= maxDepth) {
      if (el.childNodes.length) el.replaceChildren('…');
      return;
    }
    cleanClone(el, depth, maxDepth);
  }
  function snippet(el) {
    if (el === D.body || el === D.documentElement) return `<${el.tagName.toLowerCase()}>…</${el.tagName.toLowerCase()}>`;
    for (const maxDepth of [6, 3, 2, 1, 0]) {
      const c = el.cloneNode(true);
      cleanEl(c, 0, maxDepth);
      const html = c.outerHTML.replace(/\s+/g, ' ');
      if (html.length <= 1500 || maxDepth === 0) return html.length > 1500 ? html.slice(0, 1500) + '…' : html;
    }
    return '';
  }
  const STYLE_KEYS = ['display', 'position', 'box-sizing', 'width', 'height', 'min-width', 'max-width', 'margin', 'padding', 'font-family', 'font-size', 'font-weight', 'line-height', 'color', 'background-color', 'border', 'border-radius', 'overflow', 'white-space', 'text-overflow', 'text-align', 'flex-direction', 'justify-content', 'align-items', 'gap', 'z-index', 'opacity'];
  function styles(el) {
    const cs = getComputedStyle(el);
    const o = {};
    for (const k of STYLE_KEYS) o[k] = cs.getPropertyValue(k).slice(0, 300);
    return o;
  }

  // ---------- selectors and re-matching ----------
  const STATE_CLASS = /^(is-|has-)|^(active|open|opened|closed|selected|hover|focus|focused|visible|hidden|show|disabled|current|expanded|collapsed)$/;
  function stableClass(c) {
    if (!c || c.length > 40) return false;
    if (/^(css|sc|jsx|svelte|emotion|chakra|tw|astro)-/.test(c) || c.startsWith('_') || STATE_CLASS.test(c)) return false;
    if (/__[A-Za-z0-9_-]{5,}$/.test(c)) return false; // CSS modules: Button_primary__3xYz1
    return !c.split(/[-_]/).some((seg) => seg.length >= 5 && /\d/.test(seg) && /[a-z]/i.test(seg));
  }
  const stableId = (id) => !!id && id.length <= 60 && !/[:]|^\d|\d{4,}|^[a-f0-9-]{16,}$|^(radix|headlessui|mui|react-aria|rc-|ember)\b/i.test(id);
  const TESTID = ['data-testid', 'data-test', 'data-cy', 'data-qa'];
  function attrsOf(el) {
    const tid = TESTID.map((a) => el.getAttribute(a)).find(Boolean);
    const href = el.getAttribute('href');
    return {
      id: stableId(el.id) ? el.id : '',
      testid: tid || '',
      name: el.getAttribute('name') || '',
      role: el.getAttribute('role') || '',
      ariaLabel: (el.getAttribute('aria-label') || '').slice(0, 200),
      type: el.getAttribute('type') || '',
      href: href ? redactUrl(href).slice(0, 300) : '',
      classes: [...el.classList].filter(stableClass).slice(0, 12),
    };
  }
  const unique = (sel) => qsa(sel).length === 1;
  function segment(el) {
    const tag = el.tagName.toLowerCase();
    let s = tag + [...el.classList].filter(stableClass).slice(0, 2).map((c) => '.' + esc(c)).join('');
    const p = el.parentElement;
    if (p) {
      const same = [...p.children].filter((c) => c.tagName === el.tagName);
      if (same.length > 1) s += `:nth-of-type(${same.indexOf(el) + 1})`;
    }
    return s;
  }
  function anchor(el) {
    if (stableId(el.id)) return '#' + esc(el.id);
    for (const a of TESTID) {
      const v = el.getAttribute(a);
      if (v) return `[${a}="${esc(v)}"]`;
    }
    return null;
  }
  function buildSelector(el) {
    if (el === D.body) return 'body';
    if (el === D.documentElement) return 'html';
    const parts = [];
    for (let cur = el; cur && cur !== D.documentElement; cur = cur.parentElement) {
      const a = anchor(cur);
      if (a) {
        parts.unshift(a);
        const sel = parts.join(' > ');
        if (unique(sel)) return sel;
        parts[0] = segment(cur); // anchor not unique: fall back to structure
      } else parts.unshift(cur === D.body ? 'body' : segment(cur));
      const sel = parts.join(' > ');
      if (parts.length >= 2 && unique(sel)) return sel;
    }
    return parts.join(' > ');
  }
  function structuralPath(el) {
    const parts = [];
    for (let cur = el; cur && cur !== D.body && cur !== D.documentElement; cur = cur.parentElement) {
      const p = cur.parentElement;
      const same = p ? [...p.children].filter((c) => c.tagName === cur.tagName) : [];
      parts.unshift(cur.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(cur) + 1})` : ''));
    }
    return ['body', ...parts].join(' > ');
  }
  function altSelectors(el, main) {
    const tag = el.tagName.toLowerCase();
    const out = [];
    const add = (s) => { if (s && s !== main && !out.includes(s) && unique(s)) out.push(s); };
    for (const a of TESTID) if (el.getAttribute(a)) add(`${tag}[${a}="${esc(el.getAttribute(a))}"]`);
    if (el.getAttribute('aria-label')) add(`${tag}[aria-label="${esc(el.getAttribute('aria-label'))}"]`);
    if (el.getAttribute('name')) add(`${tag}[name="${esc(el.getAttribute('name'))}"]`);
    if (el !== D.body && el !== D.documentElement) add(structuralPath(el));
    return out.slice(0, 5);
  }
  // Dice coefficient on character bigrams: "Save chnages" vs "Save changes" stays similar.
  function bigrams(s) {
    const t = norm(s).toLowerCase(), m = new Map();
    for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
    return m;
  }
  function similar(a, b) {
    const A = bigrams(a), B = bigrams(b);
    let na = 0, nb = 0, i = 0;
    for (const v of A.values()) na += v;
    for (const v of B.values()) nb += v;
    if (!na || !nb) return 0;
    for (const [g, v] of A) i += Math.min(v, B.get(g) || 0);
    return (2 * i) / (na + nb);
  }
  // Evidence that `el` is the element the note was made on. Fixes may change text or classes,
  // so several weaker signals are combined; with too little evidence the note is "detached".
  function evidence(el, t) {
    if (el.tagName.toLowerCase() !== t.tag) return { score: -1, max: 0 };
    const a = t.attrs || {};
    const now = attrsOf(el);
    let score = 0, max = 0;
    for (const [k, w] of [['id', 2], ['testid', 2], ['name', 1], ['ariaLabel', 1], ['href', 1], ['role', 1], ['type', 1]]) {
      if (!a[k]) continue;
      max += w;
      if (now[k] === a[k]) score += w;
    }
    if (a.classes && a.classes.length) {
      max += 1;
      const hit = a.classes.filter((c) => now.classes.includes(c)).length;
      if (hit / a.classes.length >= 0.5) score += 1;
    }
    if (t.text) {
      max += 2;
      const txt = visibleText(el);
      if (txt === t.text) score += 2;
      else if (similar(txt, t.text) >= 0.6) score += 1;
    }
    return { score, max };
  }
  function resolve(note) {
    const t = note.target;
    if (!t) return null;
    const sels = [t.selector, ...(t.selectorAlts || [])];
    for (let i = 0; i < sels.length; i++) {
      const found = qsa(sels[i]);
      if (found.length !== 1) continue;
      const el = found[0];
      if (isOurs(el)) continue;
      const { score, max } = evidence(el, t);
      if (score < 0) continue;
      const bonus = i === 0 ? 1 : 0;
      // Nothing identifying was captured (bare element): the unique main selector is all we have.
      if (max === 0 && i === 0) return el;
      if (score + bonus >= 2 && score > 0) return el;
    }
    if (t.text && t.text.length >= 3) {
      const cands = [...qsa(t.tag)].filter((el) => !isOurs(el) && visibleText(el) === t.text);
      if (cands.length === 1) return cands[0];
    }
    return null;
  }

  // ---------- page identity ----------
  function pageKey(u) {
    let x;
    try { x = new URL(u, location.origin); } catch { return u; }
    let p = x.pathname.replace(/\/+$/, '') || '/';
    if (/^#!?\//.test(x.hash)) p += x.hash.replace(/^#!?/, '#').split('?')[0];
    return p;
  }
  const currentKey = () => pageKey(location.href);

  // ---------- DOM: host + shadow ----------
  const host = D.createElement(NAME + '-root');
  const hs = host.style;
  for (const [k, v] of Object.entries({ all: 'initial', position: 'fixed', inset: '0', width: 'auto', height: 'auto', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible', 'pointer-events': 'none', 'z-index': '2147483647', display: 'block', 'max-width': 'none', 'max-height': 'none', color: 'initial' })) hs.setProperty(k, v, 'important');
  const canPopover = typeof host.showPopover === 'function';
  if (canPopover) host.setAttribute('popover', 'manual');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
:host{all:initial}
*{box-sizing:border-box;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.r{position:fixed;inset:0;pointer-events:none;font-size:13px;line-height:1.4;color:#1f2328;-webkit-font-smoothing:antialiased}
button{font:inherit;cursor:pointer;color:inherit}
svg{display:block}
.pins{position:absolute;inset:0;overflow:hidden}
.pin{position:absolute;pointer-events:auto;display:flex;align-items:center;gap:3px;padding:1px 8px 1px 2px;border-radius:999px;background:#fff;border:2px solid var(--c);font-size:11px;font-weight:650;box-shadow:0 1px 4px rgba(0,0,0,.3);white-space:nowrap;transform:translate(-2px,calc(-100% - 3px));--b:var(--c)}
.pin svg{width:20px;height:20px}
.pin:focus-visible,.btn:focus-visible,.fab:focus-visible,.cnt:focus-visible{outline:3px solid #0969da;outline-offset:2px}
.pbox{position:absolute;border:2px dashed var(--c);border-radius:4px;display:none}
.pbox.on{display:block}
.fw{position:absolute;pointer-events:auto;display:flex;align-items:center;gap:6px;flex-direction:row-reverse}
.fab{width:52px;height:52px;border-radius:50%;border:0;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.28);touch-action:none;padding:5px;user-select:none;-webkit-user-select:none}
.fab.on{box-shadow:0 0 0 3px #15803d,0 2px 10px rgba(0,0,0,.28)}
.fab.off{--b:#8c959f}
.cnt{min-width:26px;height:26px;border-radius:13px;border:0;background:#1f2328;color:#fff;font-size:12px;font-weight:700;padding:0 7px;box-shadow:0 1px 5px rgba(0,0,0,.3)}
.cnt.warn{background:#b42318}
.ov{position:absolute;inset:0;pointer-events:auto;cursor:crosshair;touch-action:none;background:rgba(15,23,42,.06)}
.sel{position:absolute;border:2px solid #15803d;background:rgba(21,128,61,.12);border-radius:3px;display:none}
.bar{position:absolute;top:10px;left:50%;transform:translateX(-50%);background:#1f2328;color:#fff;padding:5px 5px 5px 14px;border-radius:999px;display:flex;gap:10px;align-items:center;pointer-events:auto;box-shadow:0 2px 10px rgba(0,0,0,.3);white-space:nowrap;max-width:calc(100vw - 16px)}
.bar .btn{background:#fff;border-color:#fff}
.pop{position:absolute;pointer-events:auto;background:#fff;border:1px solid #d0d7de;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.2);padding:10px;width:min(320px,calc(100vw - 16px))}
.pop h3{margin:0;font-size:13px;font-weight:700;display:flex;align-items:center;gap:6px}
.pop h3 svg{width:22px;height:22px}
.x{margin-left:auto;border:0;background:none;font-size:18px;line-height:1;padding:0 4px;color:#57606a}
textarea{display:block;width:100%;min-height:76px;max-height:40vh;resize:vertical;border:1px solid #d0d7de;border-radius:6px;padding:6px 8px;font:inherit;color:#1f2328;background:#fff;margin:8px 0}
textarea:focus{outline:2px solid #0969da;border-color:transparent}
.row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}
.sp{flex:1}
.btn{border:1px solid #d0d7de;background:#f6f8fa;border-radius:6px;padding:4px 10px;color:#1f2328;font-size:12px;font-weight:600}
.btn.pri{background:#15803d;border-color:#15803d;color:#fff}
.btn.dan{color:#b42318}
.btn[disabled]{opacity:.55;cursor:default}
.chip{display:inline-block;border-radius:999px;padding:0 8px;font-size:11px;font-weight:700;color:#fff;background:var(--c);line-height:18px;white-space:nowrap}
.muted{color:#57606a;font-size:12px}
.err{color:#b42318;font-size:12px;margin-top:6px}
.txt{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0}
.reply{white-space:pre-wrap;overflow-wrap:anywhere;background:#f6f8fa;border-left:3px solid #15803d;padding:6px 8px;border-radius:4px;margin-top:8px}
.panel{max-height:min(70vh,520px);overflow:auto;width:min(340px,calc(100vw - 16px))}
.sec{margin-top:10px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#57606a}
.it{display:flex;gap:6px;align-items:flex-start;width:100%;text-align:left;border:0;background:none;padding:5px 4px;border-radius:6px}
.it:hover{background:#f6f8fa}
.it span.t{flex:1;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;background:#f6f8fa;padding:1px 4px;border-radius:4px;overflow-wrap:anywhere}
.toast{position:absolute;pointer-events:none;background:#1f2328;color:#fff;padding:6px 10px;border-radius:6px;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,.3)}
</style><div class="r"><div class="pins"></div><div class="layer"></div></div>`;
  const R = root.querySelector('.r');
  const pinsEl = root.querySelector('.pins');
  const layer = root.querySelector('.layer');

  function mount() {
    if (!host.isConnected) D.documentElement.appendChild(host);
    if (canPopover) {
      try { if (!host.matches(':popover-open')) host.showPopover(); } catch {}
    }
  }
  function bringToFront() {
    if (!canPopover) return;
    try { host.hidePopover(); host.showPopover(); } catch {}
  }
  const isOurs = (el) => el === host || (el && el.tagName && el.tagName.toLowerCase() === NAME + '-root');

  // ---------- state ----------
  const S = {
    notes: [],
    conn: 'connecting', // ok | offline | wrong_project | error
    connMsg: '',
    projectName: '',
    mode: 'idle', // idle | draw | compose
    draft: null,
    card: null, // note id
    cardEdit: false,
    panel: false,
    resolved: new Map(), // id -> element | null
    hover: null,
  };

  // ---------- network ----------
  async function api(method, path, body) {
    const headers = { [HEADER]: PROJECT };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let r;
    try {
      r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store', mode: 'cors' });
    } catch {
      const e = new Error(`Can't reach the ${NAME} server at ${BASE}.`);
      e.code = 'offline';
      throw e;
    }
    let data = null;
    try { data = await r.json(); } catch {}
    if (!r.ok) {
      const e = new Error((data && (data.message || data.error)) || 'HTTP ' + r.status);
      e.code = (data && data.error) || 'http_' + r.status;
      throw e;
    }
    return data;
  }
  function setConn(err) {
    if (!err) { S.conn = 'ok'; S.connMsg = ''; }
    else if (err.code === 'offline') { S.conn = 'offline'; S.connMsg = err.message; }
    else if (err.code === 'wrong_project') { S.conn = 'wrong_project'; S.connMsg = err.message; }
    else { S.conn = 'error'; S.connMsg = err.message; }
  }
  let loading = null;
  async function loadNotes() {
    if (loading) return loading;
    loading = (async () => {
      try {
        const d = await api('GET', '/api/notes');
        S.notes = d.notes || [];
        S.projectName = d.projectName || '';
        setConn(null);
        S.dirty = true;
        return true;
      } catch (e) {
        setConn(e);
        return false;
      } finally {
        loading = null;
        renderAll();
      }
    })();
    return loading;
  }
  let es = null;
  function connectEvents() {
    if (!W.EventSource || (es && es.readyState !== 2)) return;
    es = new EventSource(`${BASE}/api/events?project=${encodeURIComponent(PROJECT)}`);
    es.onmessage = () => loadNotes();
    es.onerror = () => { if (es.readyState === 2) loadNotes(); else if (S.conn === 'ok') loadNotes(); };
  }

  // ---------- layout of pins ----------
  const pinEls = new Map(); // id -> {pin, box}
  let lastResolve = 0;
  function pageNotes() {
    const k = currentKey();
    return S.notes.filter((n) => n.page && pageKey(n.page.url) === k);
  }
  function resolveAll() {
    lastResolve = performance.now();
    S.dirty = false;
    const keep = new Map();
    for (const n of pageNotes()) keep.set(n.id, resolve(n));
    S.resolved = keep;
  }
  function viewBox(note, el) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    const b = note.target.boxRelative || { x: 0, y: 0, w: 1, h: 1 };
    return { x: r.left + b.x * r.width, y: r.top + b.y * r.height, w: b.w * r.width, h: b.h * r.height };
  }
  function layout() {
    if (S.dirty || performance.now() - lastResolve > 1000) resolveAll();
    const seen = new Set();
    for (const n of pageNotes()) {
      const el = S.resolved.get(n.id);
      const vb = el ? viewBox(n, el) : null;
      if (!vb) continue;
      seen.add(n.id);
      let p = pinEls.get(n.id);
      if (!p) {
        const pin = h('button', { class: 'pin', type: 'button', onclick: (e) => { e.stopPropagation(); openCard(n.id); }, onpointerenter: () => { S.hover = n.id; layout(); }, onpointerleave: () => { S.hover = null; layout(); } });
        const box = h('div', { class: 'pbox' });
        pinsEl.append(box, pin);
        p = { pin, box };
        pinEls.set(n.id, p);
      }
      const s = st(n.status);
      const label = `#${n.seq} ${s.label}`;
      if (p.label !== label) {
        p.label = label;
        p.pin.innerHTML = CHAMELEON;
        p.pin.append(label);
        p.pin.setAttribute('aria-label', `Note #${n.seq}, ${s.label}: ${n.comment}`);
        p.pin.title = n.comment;
      }
      p.pin.style.setProperty('--c', s.c);
      p.box.style.setProperty('--c', s.c);
      p.pin.style.left = Math.round(vb.x) + 'px';
      p.pin.style.top = Math.round(Math.max(vb.y, 26)) + 'px';
      Object.assign(p.box.style, { left: vb.x + 'px', top: vb.y + 'px', width: vb.w + 'px', height: vb.h + 'px' });
      p.box.classList.toggle('on', S.hover === n.id || S.card === n.id);
    }
    for (const [id, p] of pinEls) if (!seen.has(id)) { p.pin.remove(); p.box.remove(); pinEls.delete(id); }
    if (S.card) placeCard();
    updateBadge();
  }
  function updateBadge() {
    const here = pageNotes();
    const active = here.filter((n) => n.status === 'open' || n.status === 'in_progress').length;
    const detached = here.filter((n) => !S.resolved.get(n.id)).length;
    const text = S.conn !== 'ok' ? '!' : String(active);
    const title = S.conn !== 'ok' ? S.connMsg : `${active} open on this page` + (detached ? `, ${detached} detached` : '');
    if (cnt.textContent !== text) cnt.textContent = text;
    cnt.classList.toggle('warn', S.conn !== 'ok' || detached > 0);
    if (cnt.title !== title) { cnt.title = title; cnt.setAttribute('aria-label', 'Show notes: ' + title); }
  }
  let raf = 0;
  function schedule(dirty) {
    if (dirty) S.dirty = true;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; layout(); });
  }

  // ---------- the floating button ----------
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': `${NAME}: draw a note`, title: `${NAME}: click to draw a note, drag to move`, html: CHAMELEON });
  const cnt = h('button', { class: 'cnt', type: 'button', 'aria-label': 'Show notes', title: 'Notes', onclick: (e) => { e.stopPropagation(); togglePanel(); } }, '0');
  const fw = h('div', { class: 'fw', 'data-ui': '' }, fab, cnt);
  R.append(fw);
  let fabPos = store.get('fab') || { r: 20, b: 20 };
  function placeFab() {
    const r = clamp(fabPos.r, 4, Math.max(4, innerWidth - fw.offsetWidth - 4));
    const b = clamp(fabPos.b, 4, Math.max(4, innerHeight - fw.offsetHeight - 4));
    fw.style.right = r + 'px';
    fw.style.bottom = b + 'px';
    fw.style.left = fw.style.top = 'auto';
  }
  (() => {
    let start = null;
    fab.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, r: fabPos.r, b: fabPos.b, moved: false, id: e.pointerId };
      fab.setPointerCapture(e.pointerId);
    });
    fab.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) < 6) return;
      start.moved = true;
      fabPos = { r: start.r - dx, b: start.b - dy };
      placeFab();
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const moved = start.moved;
      start = null;
      if (moved) {
        fabPos = { r: parseFloat(fw.style.right), b: parseFloat(fw.style.bottom) };
        store.set('fab', fabPos);
      } else if (e.type === 'pointerup') {
        S.mode === 'idle' ? startDraw() : cancelDraw();
      }
    };
    fab.addEventListener('pointerup', end);
    fab.addEventListener('pointercancel', end);
    fab.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.mode === 'idle' ? startDraw() : cancelDraw(); }
    });
  })();

  // ---------- draw mode ----------
  let ov = null, sel = null, drag = null;
  function startDraw() {
    if (S.conn !== 'ok') { S.panel = true; renderAll(); return; }
    closeCard(); S.panel = false;
    S.mode = 'draw';
    if (D.activeElement && D.activeElement !== D.body && D.activeElement.blur) D.activeElement.blur();
    bringToFront();
    sel = h('div', { class: 'sel' });
    ov = h('div', { class: 'ov' }, sel);
    const bar = h('div', { class: 'bar', 'data-ui': '', role: 'status' },
      h('span', null, 'Drag a box around the problem, or click an element. Esc cancels.'),
      h('button', { class: 'btn', type: 'button', onclick: (e) => { e.stopPropagation(); cancelDraw(); } }, 'Cancel'));
    ov.append(bar);
    R.insertBefore(ov, layer);
    fab.classList.add('on');
  }
  function cancelDraw() {
    S.mode = 'idle'; S.draft = null; drag = null;
    if (ov) ov.remove();
    ov = sel = null;
    layer.querySelectorAll('.composer').forEach((x) => x.remove());
    fab.classList.remove('on');
    renderAll();
  }
  function showSel(b) {
    Object.assign(sel.style, { display: 'block', left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
  }
  function siteElementAt(x, y) {
    const prevOv = ov && ov.style.pointerEvents;
    if (ov) ov.style.pointerEvents = 'none';
    pinsEl.style.visibility = 'hidden';
    let el = null;
    try {
      el = (D.elementsFromPoint(x, y) || []).find((e) => !isOurs(e) && e !== D.documentElement) || null;
    } finally {
      if (ov) ov.style.pointerEvents = prevOv || '';
      pinsEl.style.visibility = '';
    }
    return el;
  }
  function commonAncestor(a, b) {
    const set = new Set();
    for (let x = a; x; x = x.parentElement) set.add(x);
    for (let y = b; y; y = y.parentElement) if (set.has(y)) return y;
    return D.body;
  }
  function pickTarget(b) {
    const pts = b.w < 6 && b.h < 6
      ? [[b.x, b.y]]
      : [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]].map(([fx, fy]) => [b.x + fx * b.w, b.y + fy * b.h]);
    const els = pts.map(([x, y]) => siteElementAt(x, y)).filter(Boolean);
    if (!els.length) return D.body;
    return els.reduce(commonAncestor);
  }
  function drawEvent(e) {
    if (e.type === 'pointerdown') {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      showSel({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
    } else if (e.type === 'pointermove' && drag && e.pointerId === drag.id) {
      showSel(boxFrom(drag, e));
    } else if (e.type === 'pointerup' && drag && e.pointerId === drag.id) {
      const b = boxFrom(drag, e);
      drag = null;
      finishBox(b);
    } else if (e.type === 'pointercancel') {
      drag = null;
      if (sel) sel.style.display = 'none';
    }
  }
  const boxFrom = (a, e) => ({ x: Math.min(a.x, e.clientX), y: Math.min(a.y, e.clientY), w: Math.abs(e.clientX - a.x), h: Math.abs(e.clientY - a.y) });
  function finishBox(b) {
    const el = pickTarget(b);
    const r = el.getBoundingClientRect();
    if (b.w < 6 && b.h < 6) b = { x: r.left, y: r.top, w: r.width, h: r.height };
    showSel(b);
    const rw = r.width || 1, rh = r.height || 1;
    const selector = buildSelector(el);
    S.draft = {
      box: b,
      target: {
        selector,
        selectorAlts: altSelectors(el, selector),
        tag: el.tagName.toLowerCase(),
        text: visibleText(el),
        html: snippet(el),
        styles: styles(el),
        rect: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height },
        boxRelative: { x: (b.x - r.left) / rw, y: (b.y - r.top) / rh, w: b.w / rw, h: b.h / rh },
        attrs: attrsOf(el),
      },
    };
    S.mode = 'compose';
    renderComposer();
  }
  function renderComposer() {
    layer.querySelectorAll('.composer').forEach((x) => x.remove());
    const d = S.draft;
    const ta = h('textarea', { 'aria-label': 'Comment', placeholder: 'What should change here?', maxlength: '2000' });
    const err = h('div', { class: 'err', role: 'alert' });
    const save = h('button', { class: 'btn pri', type: 'button' }, 'Save note');
    const pop = h('div', { class: 'pop composer', 'data-ui': '' },
      h('h3', { html: CHAMELEON }, 'New note', h('span', { class: 'muted', style: 'font-weight:400;margin-left:4px' }, `<${d.target.tag}>`)),
      ta, err,
      h('div', { class: 'row' }, h('span', { class: 'muted sp' }, 'Ctrl+Enter saves · Esc cancels'),
        h('button', { class: 'btn', type: 'button', onclick: cancelDraw }, 'Cancel'), save));
    const submit = async () => {
      const comment = ta.value.trim();
      if (!comment) { err.textContent = 'Write a comment first.'; ta.focus(); return; }
      save.disabled = true; err.textContent = '';
      try {
        const res = await api('POST', '/api/notes', {
          comment,
          page: { url: redactUrl(location.href), title: D.title.slice(0, 300), viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 }, scroll: { x: scrollX, y: scrollY } },
          box: { x: d.box.x + scrollX, y: d.box.y + scrollY, w: d.box.w, h: d.box.h },
          target: d.target,
        });
        cancelDraw();
        if (res && res.note) S.notes = [...S.notes.filter((n) => n.id !== res.note.id), res.note];
        setConn(null);
        schedule(true);
        toast(`Saved note #${res.note.seq}`);
      } catch (e) {
        save.disabled = false;
        err.textContent = e.message;
        if (e.code === 'offline' || e.code === 'wrong_project') setConn(e);
      }
    };
    save.addEventListener('click', submit);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); cancelDraw(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
    });
    layer.append(pop);
    placeNear(pop, d.box);
    ta.focus();
  }
  function placeNear(pop, b) {
    const pw = pop.offsetWidth, ph = pop.offsetHeight, m = 8;
    let x = clamp(b.x, m, innerWidth - pw - m);
    let y = b.y + b.h + m;
    if (y + ph > innerHeight - m) y = b.y - ph - m;
    if (y < m) y = clamp(innerHeight - ph - m, m, innerHeight);
    pop.style.left = x + 'px';
    pop.style.top = y + 'px';
  }

  // Block the site from reacting while drawing. Registered at load in the capture phase on window.
  const BLOCK = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'keydown', 'keyup', 'keypress'];
  function inUi(e) {
    return e.composedPath().some((n) => n.nodeType === 1 && n.hasAttribute && n.hasAttribute('data-ui'));
  }
  function guard(e) {
    if (S.mode === 'idle') return;
    if (inUi(e)) return; // our toolbar/composer: the host listener below stops it reaching the site
    if (e.type === 'keydown' && e.key === 'Escape') cancelDraw();
    else if (S.mode === 'draw' && e.type.startsWith('pointer')) drawEvent(e);
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  }
  for (const t of BLOCK) W.addEventListener(t, guard, { capture: true, passive: false });
  // Events that start inside the widget never bubble out to the site.
  for (const t of [...BLOCK, 'input', 'change', 'beforeinput', 'focusin', 'focusout', 'paste', 'copy', 'cut', 'wheel']) host.addEventListener(t, (e) => e.stopPropagation());

  // ---------- note card ----------
  function openCard(id) {
    S.card = id; S.cardEdit = false; S.panel = false;
    renderAll();
  }
  function closeCard() {
    S.card = null; S.cardEdit = false;
    layer.querySelectorAll('.card').forEach((x) => x.remove());
  }
  function renderCard() {
    layer.querySelectorAll('.card').forEach((x) => x.remove());
    const n = S.notes.find((x) => x.id === S.card);
    if (!n) { S.card = null; return; }
    const s = st(n.status);
    const err = h('div', { class: 'err', role: 'alert' });
    const run = async (fn) => {
      try { await fn(); err.textContent = ''; } catch (e) { err.textContent = e.message; }
    };
    let body;
    if (S.cardEdit) {
      const ta = h('textarea', { 'aria-label': 'Comment', maxlength: '2000' });
      ta.value = n.comment;
      const save = () => run(async () => {
        const r = await api('PATCH', '/api/notes/' + n.id, { comment: ta.value });
        replaceNote(r.note); S.cardEdit = false; renderAll();
      });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); S.cardEdit = false; renderAll(); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
      });
      body = [ta, h('div', { class: 'row' }, h('span', { class: 'sp' }),
        h('button', { class: 'btn', type: 'button', onclick: () => { S.cardEdit = false; renderAll(); } }, 'Cancel'),
        h('button', { class: 'btn pri', type: 'button', onclick: save }, 'Save'))];
      setTimeout(() => ta.focus(), 0);
    } else {
      const del = h('button', { class: 'btn dan', type: 'button' }, 'Delete');
      del.addEventListener('click', () => {
        if (del.dataset.confirm) return run(async () => { await api('DELETE', '/api/notes/' + n.id); S.notes = S.notes.filter((x) => x.id !== n.id); closeCard(); schedule(true); renderAll(); });
        del.dataset.confirm = '1'; del.textContent = 'Really delete?';
      });
      body = [
        h('p', { class: 'txt' }, n.comment),
        n.reply ? h('div', { class: 'reply' }, h('strong', null, 'Claude: '), n.reply) : null,
        h('div', { class: 'muted', style: 'margin-top:8px' }, h('code', null, n.page ? n.page.url : ''), ' · ', new Date(n.updatedAt).toLocaleString()),
        S.resolved.get(n.id) ? null : h('div', { class: 'muted', style: 'margin-top:4px' }, 'Detached: the element was not found on this page, so no pin is shown.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => { S.cardEdit = true; renderAll(); } }, 'Edit'),
          n.status === 'fixed' || n.status === 'rejected' ? h('button', { class: 'btn', type: 'button', onclick: () => run(async () => { const r = await api('PATCH', '/api/notes/' + n.id, { status: 'open' }); replaceNote(r.note); renderAll(); }) }, 'Reopen') : null,
          h('span', { class: 'sp' }), del),
      ];
    }
    const pop = h('div', { class: 'pop card', 'data-ui': '', role: 'dialog', 'aria-label': `Note #${n.seq}`, style: `--c:${s.c};--b:${s.c}` },
      h('h3', { html: CHAMELEON }, `Note #${n.seq}`, h('span', { class: 'chip' }, s.label), h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => { closeCard(); layout(); } }, '×')),
      ...body, err);
    layer.append(pop);
    placeCard();
  }
  function placeCard() {
    const pop = layer.querySelector('.card');
    if (!pop) return;
    const n = S.notes.find((x) => x.id === S.card);
    const el = n && S.resolved.get(n.id);
    const vb = el && viewBox(n, el);
    if (vb) placeNear(pop, vb);
    else { pop.style.left = clamp(innerWidth / 2 - pop.offsetWidth / 2, 8, innerWidth) + 'px'; pop.style.top = '15vh'; }
  }
  function replaceNote(note) {
    S.notes = S.notes.map((x) => (x.id === note.id ? note : x));
  }

  // ---------- list panel ----------
  function togglePanel() {
    S.panel = !S.panel;
    if (S.panel) closeCard();
    renderAll();
  }
  function renderPanel() {
    layer.querySelectorAll('.panel').forEach((x) => x.remove());
    if (!S.panel) return;
    const here = pageNotes();
    const attached = here.filter((n) => S.resolved.get(n.id));
    const detached = here.filter((n) => !S.resolved.get(n.id));
    const others = S.notes.filter((n) => !here.includes(n) && n.status !== 'fixed' && n.status !== 'rejected');
    const item = (n, onclick) => h('button', { class: 'it', type: 'button', onclick, style: `--c:${st(n.status).c}` },
      h('span', { class: 'chip' }, `#${n.seq} ${st(n.status).label}`), h('span', { class: 't' }, n.comment));
    const kids = [h('h3', { html: CHAMELEON }, NAME, S.projectName ? h('span', { class: 'muted', style: 'font-weight:400' }, '· ' + S.projectName) : null,
      h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: togglePanel }, '×'))];
    if (S.conn !== 'ok') {
      kids.push(h('div', { class: 'err' }, S.connMsg || 'Not connected.'));
      if (S.conn === 'offline') kids.push(h('p', { class: 'muted' }, 'Start Claude Code in this project, or run ', h('code', null, 'node <plugin>/server/index.js --http-only'), ' in the project folder.'));
      if (S.conn === 'wrong_project') kids.push(h('p', { class: 'muted' }, 'Another project is using this port. Notes are not saved, so they cannot land in the wrong project.'));
      kids.push(h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => loadNotes().then((ok) => ok && connectEvents()) }, 'Retry')));
    } else {
      kids.push(h('div', { class: 'row' }, h('button', { class: 'btn pri', type: 'button', onclick: () => { S.panel = false; startDraw(); } }, 'Draw a note')));
      kids.push(h('div', { class: 'sec' }, `On this page (${attached.length})`));
      if (!attached.length) kids.push(h('div', { class: 'muted' }, 'No pinned notes here.'));
      for (const n of attached) kids.push(item(n, () => { S.resolved.get(n.id).scrollIntoView({ block: 'center', behavior: 'smooth' }); openCard(n.id); }));
      if (detached.length) {
        kids.push(h('div', { class: 'sec' }, `Detached (${detached.length})`), h('div', { class: 'muted' }, 'Their element is not on the page right now.'));
        for (const n of detached) kids.push(item(n, () => openCard(n.id)));
      }
      if (others.length) {
        kids.push(h('div', { class: 'sec' }, `Open on other pages (${others.length})`));
        for (const n of others) kids.push(h('button', { class: 'it', type: 'button', onclick: () => { if (/^\/(?!\/)/.test(n.page.url)) location.assign(n.page.url); } }, h('code', null, n.page.url), h('span', { class: 't' }, `#${n.seq} ${n.comment}`)));
      }
    }
    const pop = h('div', { class: 'pop panel', 'data-ui': '', role: 'dialog', 'aria-label': `${NAME} notes` }, ...kids);
    layer.append(pop);
    const fr = fw.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    pop.style.left = clamp(fr.right - pw, 8, innerWidth - pw - 8) + 'px';
    pop.style.top = (fr.top - ph - 8 >= 8 ? fr.top - ph - 8 : clamp(fr.bottom + 8, 8, innerHeight - ph - 8)) + 'px';
  }

  // ---------- render ----------
  function renderAll() {
    mount();
    fab.classList.toggle('off', S.conn !== 'ok');
    placeFab();
    layout();
    if (S.card) renderCard(); else layer.querySelectorAll('.card').forEach((x) => x.remove());
    renderPanel();
  }
  let toastEl = null;
  function toast(msg) {
    if (toastEl) toastEl.remove();
    toastEl = h('div', { class: 'toast', role: 'status' }, msg);
    R.append(toastEl);
    const fr = fw.getBoundingClientRect();
    toastEl.style.left = clamp(fr.right - toastEl.offsetWidth, 8, innerWidth) + 'px';
    toastEl.style.top = Math.max(8, fr.top - toastEl.offsetHeight - 8) + 'px';
    const t = toastEl;
    setTimeout(() => t.remove(), 2200);
  }

  // ---------- keeping pins attached ----------
  let lastHref = location.href;
  function onRoute() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    S.resolved = new Map();
    if (S.card) closeCard();
    S.dirty = true;
    renderAll();
  }
  for (const k of ['pushState', 'replaceState']) {
    const orig = history[k];
    if (typeof orig !== 'function') continue;
    history[k] = function (...a) {
      const r = orig.apply(this, a);
      setTimeout(onRoute, 0);
      return r;
    };
  }
  W.addEventListener('popstate', onRoute);
  W.addEventListener('hashchange', onRoute);
  W.addEventListener('scroll', () => schedule(false), { capture: true, passive: true });
  W.addEventListener('resize', () => { placeFab(); schedule(true); }, { passive: true });
  W.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.mode === 'idle' && (S.card || S.panel)) { closeCard(); S.panel = false; renderAll(); }
  });
  let moTimer = 0;
  const mo = new MutationObserver(() => {
    if (!host.isConnected) mount();
    if (moTimer) return;
    moTimer = setTimeout(() => { moTimer = 0; schedule(true); if (S.panel) renderPanel(); }, 120);
  });
  function observe() {
    mo.observe(D.documentElement, { childList: true });
    if (D.body) mo.observe(D.body, { childList: true, subtree: true, attributes: true, characterData: true });
  }
  setInterval(() => {
    if (!PROJECT) return;
    onRoute();
    if (S.mode === 'idle') schedule(false); // layout shifts that cause no mutation (fonts, transitions)
    if (!es || es.readyState === 2) loadNotes().then((ok) => ok && connectEvents());
  }, 1000);

  function boot() {
    mount();
    observe();
    placeFab();
    if (!PROJECT) { S.conn = 'error'; S.connMsg = `The script tag has no data-${NAME}-project attribute. Run /${NAME}:setup.`; renderAll(); return; }
    loadNotes().then((ok) => ok && connectEvents());
    renderAll();
  }
  if (D.body) boot();
  else D.addEventListener('DOMContentLoaded', boot, { once: true });
})();
