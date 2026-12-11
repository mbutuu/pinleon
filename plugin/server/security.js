// @ts-check
// Request checks. Note text goes straight to a coding agent, so only local pages may write notes.

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Is this Origin a local development origin (http/https on localhost, 127.0.0.1, [::1], *.localhost)?
 * @param {string} origin
 */
export function isLocalOrigin(origin) {
  let u;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.origin !== origin) return false; // reject paths, credentials, trailing junk
  const h = u.hostname.toLowerCase();
  return LOCAL_HOSTNAMES.has(h) || h.endsWith('.localhost');
}

/**
 * @param {string | undefined} origin
 * @param {string[]} extra exact origins allowed by config
 */
export function isAllowedOrigin(origin, extra) {
  if (!origin || origin === 'null') return false;
  return isLocalOrigin(origin) || extra.includes(origin);
}

/**
 * The Host header must name this server: blocks DNS-rebinding pages that resolve
 * evil.example to 127.0.0.1.
 * @param {string | undefined} host
 * @param {number} port
 */
export function isAllowedHost(host, port) {
  if (!host) return false;
  const h = host.toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
}

/** @param {string | undefined} ct */
export function isJsonContentType(ct) {
  if (!ct) return false;
  return ct.split(';')[0].trim().toLowerCase() === 'application/json';
}

export const LIMITS = {
  body: 64 * 1024,
  comment: 2000,
  reply: 4000,
  html: 4000,
  text: 600,
  selector: 1000,
  url: 2000,
  title: 300,
  styleValue: 300,
  styleKeys: 40,
  selectorAlts: 6,
  classes: 12,
  attr: 300,
};

const SENSITIVE_NAME = /(token|secret|passw|pwd|api[-_]?key|apikey|csrf|xsrf|nonce|auth|session|cookie|credential|signature|sig$|^code$|^key$)/i;

/** Is a query-parameter or attribute name likely to carry a secret? */
export function isSensitiveName(/** @type {string} */ name) {
  return SENSITIVE_NAME.test(name);
}

const TOKEN_PATTERNS = [
  /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, // JWT
  /\b(?:sk|pk|rk)[-_](?:live|test)?[-_]?[A-Za-z0-9]{16,}\b/g, // API keys (stripe-like, openai-like)
  /\b(?:ghp|gho|ghu|ghs|github_pat|xox[abpr]|glpat)[-_][A-Za-z0-9_-]{16,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b[a-f0-9]{32,}\b/gi, // long hex
  // long base64-ish run with mixed case and digits (not '/', so URL paths survive)
  /(?<![A-Za-z0-9+_-])(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[A-Z])(?=[A-Za-z0-9+_-]*[a-z])[A-Za-z0-9+_-]{32,}={0,2}/g,
];

// Control and invisible formatting characters (bidi overrides, zero-width) can hide text from
// the developer while the agent still reads it. Keep \n and \t.
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
export function stripInvisible(/** @type {string} */ s) {
  return s.replace(INVISIBLE, '');
}

/** Replace token-like substrings. */
export function redactText(/** @type {string} */ s) {
  let out = stripInvisible(s);
  for (const re of TOKEN_PATTERNS) out = out.replace(re, '[redacted]');
  return out;
}

/**
 * Keep path, query and hash, but blank out values of sensitive-looking parameters.
 * @param {string} url a path like /a?b=c#d (origin-relative)
 */
export function redactUrl(url) {
  let u;
  try {
    u = new URL(url, 'http://x.invalid');
  } catch {
    return '';
  }
  for (const k of [...u.searchParams.keys()]) if (isSensitiveName(k)) u.searchParams.set(k, '[redacted]');
  let hash = u.hash;
  if (hash.includes('=')) {
    hash = hash.replace(/([#&?;])([^=&#]+)=([^&#]*)/g, (m, sep, k, _v) => (isSensitiveName(k) ? `${sep}${k}=[redacted]` : m));
  }
  return redactText(u.pathname + u.search + hash);
}

/**
 * Second line of defence for HTML captured by the widget (the widget already strips these).
 * Regex based, so best effort: removes value attributes, event handlers, sensitive attributes,
 * scripts and textarea contents.
 * @param {string} html
 */
export function redactHtml(html) {
  let s = html;
  s = s.replace(/<script\b[\s\S]*?(<\/script>|$)/gi, '');
  s = s.replace(/<(textarea)\b([^>]*)>[\s\S]*?(<\/textarea>|$)/gi, '<$1$2></$1>');
  s = s.replace(/<(select)\b([^>]*)>[\s\S]*?(<\/select>|$)/gi, '<$1$2></$1>');
  s = s.replace(/\s([^\s=<>"'/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g, (m, name) => {
    const n = String(name).toLowerCase();
    if (n === 'value' || n.startsWith('on') || isSensitiveName(n)) return '';
    return m;
  });
  return redactText(s);
}
