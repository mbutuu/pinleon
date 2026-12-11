import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalOrigin, isAllowedOrigin, isAllowedHost, isJsonContentType, redactText, redactUrl, redactHtml, stripInvisible } from '../../plugin/server/security.js';

test('local origins', () => {
  for (const o of ['http://localhost:5173', 'https://localhost', 'http://127.0.0.1:8000', 'http://[::1]:3000', 'http://app.localhost:5173']) assert.equal(isLocalOrigin(o), true, o);
  for (const o of ['https://evil.example', 'http://localhost.evil.example', 'http://127.0.0.1.nip.io', 'http://10.0.0.5:3000', 'http://192.168.1.2', 'file://', 'null', '', 'ftp://localhost', 'http://localhost:5173/path', 'http://user@localhost', 'http://localhost:5173.evil.example'])
    assert.equal(isLocalOrigin(o), false, o);
});

test('allowed origins: null and missing are refused, config adds exact origins only', () => {
  assert.equal(isAllowedOrigin(undefined, []), false);
  assert.equal(isAllowedOrigin('null', ['null']), false);
  assert.equal(isAllowedOrigin('https://app.test', ['https://app.test']), true);
  assert.equal(isAllowedOrigin('https://app.test:444', ['https://app.test']), false);
});

test('Host header must be this server (DNS rebinding)', () => {
  assert.equal(isAllowedHost('127.0.0.1:4747', 4747), true);
  assert.equal(isAllowedHost('localhost:4747', 4747), true);
  assert.equal(isAllowedHost('evil.example:4747', 4747), false);
  assert.equal(isAllowedHost('127.0.0.1:4748', 4747), false);
  assert.equal(isAllowedHost('127.0.0.1', 4747), false);
  assert.equal(isAllowedHost(undefined, 4747), false);
});

test('content type', () => {
  assert.equal(isJsonContentType('application/json'), true);
  assert.equal(isJsonContentType('application/json; charset=utf-8'), true);
  for (const c of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonp', undefined]) assert.equal(isJsonContentType(c), false, c);
});

test('token redaction keeps ordinary text and paths', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  assert.equal(redactText(`token ${jwt} end`), 'token [redacted] end');
  assert.equal(redactText('key sk-live-abcdEFGH1234ijklMNOP5678'), 'key [redacted]');
  assert.equal(redactText('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), '[redacted]');
  assert.equal(redactText('AKIAIOSFODNN7EXAMPLE'), '[redacted]');
  for (const keep of ['Save changes', '/assets/very-long-file-name-for-the-dashboard-page.js', 'grid-cols-12 md:px-6 hover:bg-slate-100', 'Rolled oats €3.20'])
    assert.equal(redactText(keep), keep);
});

test('URL redaction: sensitive query/hash params blanked, others kept', () => {
  assert.equal(redactUrl('/cb?code=abc&state=x&tab=2'), '/cb?code=%5Bredacted%5D&state=x&tab=2');
  assert.equal(redactUrl('/a#access_token=xyz&type=bearer'), '/a#access_token=[redacted]&type=bearer');
  assert.equal(redactUrl('/settings/profile'), '/settings/profile');
  assert.equal(redactUrl('/#/users/3?session=s1'), '/#/users/3?session=[redacted]');
});

test('HTML redaction (server-side second pass)', () => {
  const html = '<form><input name="email" value="me@x.com"><input type="hidden" name="csrf" value="tok"><textarea>my secret</textarea><select><option selected>Visa</option></select><button onclick="steal()" data-auth-token="t">Go</button><script>alert(1)</script></form>';
  const out = redactHtml(html);
  for (const bad of ['me@x.com', 'tok', 'my secret', 'Visa', 'steal', 'data-auth-token', 'alert']) assert.ok(!out.includes(bad), bad);
  assert.ok(out.includes('name="email"'));
  assert.ok(out.includes('>Go</button>'));
});

test('invisible and bidi control characters are removed', () => {
  assert.equal(stripInvisible('a‮b​c⁦d\u0000e\nf\tg'), 'abcde\nf\tg');
});
