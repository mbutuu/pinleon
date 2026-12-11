// @ts-check
// Definition-of-done checks on the Vite React demo (set up by a real /pinleon:setup run).
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const APP = path.resolve('demo/react-vite');
const NOTES = path.join(APP, '.pinleon/notes');
const CONFIG = JSON.parse(fs.readFileSync(path.join(APP, '.pinleon/config.json'), 'utf8'));
const SHOTS = path.resolve('test-evidence');
fs.mkdirSync(SHOTS, { recursive: true });
const W = 'pinleon-root';

function clearNotes() {
  fs.mkdirSync(NOTES, { recursive: true });
  for (const f of fs.readdirSync(NOTES)) fs.unlinkSync(path.join(NOTES, f));
}
const readNotes = () => fs.readdirSync(NOTES).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(NOTES, f), 'utf8')));

async function addNote(page, target, comment) {
  const b = await target.boundingBox();
  await page.locator(`${W} .fab`).click();
  await page.mouse.move(b.x - 4, b.y - 4);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width + 4, b.y + b.height + 4, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.type(comment);
  await page.locator(`${W} .composer .btn.pri`).click();
  await expect(page.locator(`${W} .composer`)).toHaveCount(0);
}
async function expectPinOn(pin, target) {
  await expect(pin).toBeVisible();
  const p = await pin.boundingBox();
  const t = await target.boundingBox();
  expect(Math.abs(p.x - (t.x - 6))).toBeLessThan(6);
  expect(Math.abs(p.y + p.height - Math.max(t.y - 4, 26) + 3)).toBeLessThan(6);
}

test.beforeEach(() => clearNotes());

test('React: the dev server injects the tag; the production build does not contain it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator(`script[data-pinleon-project="${CONFIG.projectId}"]`)).toHaveCount(1);
  await expect(page.locator(`${W} .fab`)).toBeVisible();
  const out = path.join('/tmp', `pinleon-build-${process.pid}`);
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { cwd: APP, stdio: 'ignore' });
  const files = fs.readdirSync(out, { recursive: true }).map((f) => path.join(out, String(f))).filter((f) => fs.statSync(f).isFile());
  const all = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  expect(all.length).toBeGreaterThan(1000);
  expect(all).not.toContain(CONFIG.projectId);
  expect(all).not.toContain('widget.js');
  expect(all).not.toContain('127.0.0.1:' + CONFIG.port);
  fs.rmSync(out, { recursive: true });
});

test('React: draw, comment, reload, mobile; the pin survives constant re-renders and CSS-module class names', async ({ page }) => {
  await page.goto('/');
  const add = page.locator('[data-testid=product-olive] button');
  await addNote(page, add, 'This button should say "Add" on mobile');
  const [n] = readNotes();
  expect(n.target.tag).toBe('button');
  expect(n.target.selector).toContain('[data-testid="product-olive"]');
  expect(n.target.selector).not.toMatch(/\._/); // hashed CSS-module classes are not used
  const pin = page.locator(`${W} .pin`);
  await expectPinOn(pin, add);
  // the clock re-renders the page every second: the pin must stay put
  await page.waitForTimeout(2200);
  await expectPinOn(pin, add);
  await page.screenshot({ path: path.join(SHOTS, '20-react-desktop.png') });

  await page.reload();
  await expectPinOn(page.locator(`${W} .pin`), add);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await add.scrollIntoViewIfNeeded();
  await expectPinOn(page.locator(`${W} .pin`), add);
  await page.screenshot({ path: path.join(SHOTS, '21-react-mobile.png') });
});

test('React: a note made at mobile width re-attaches at desktop width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const price = page.locator('[data-testid=product-lentils] span').filter({ hasText: '€' });
  await price.scrollIntoViewIfNeeded();
  await addNote(page, price, 'Price is unreadable');
  expect(readNotes()[0].page.viewport.w).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expectPinOn(page.locator(`${W} .pin`), price);
});

test('React: client-side routes, and controlled inputs (React writes value attributes) never leak', async ({ page }) => {
  await page.goto('/');
  await addNote(page, page.locator('h1'), 'Heading too small');
  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page.locator(`${W} .pin`)).toHaveCount(0);
  await page.fill('input[name=name]', 'Dana Secretname');
  await page.fill('input[name=email]', 'dana.private@example.com');
  await page.fill('input[name=password]', 'correct-horse-battery');
  await page.fill('input[name=apiKey]', 'sk-live-A1b2C3d4E5f6G7h8I9j0K1l2');
  // React mirrors controlled values into the value attribute:
  expect(await page.locator('input[name=email]').getAttribute('value')).toBe('dana.private@example.com');
  await addNote(page, page.locator('.account form'), 'Fields need more spacing');
  await addNote(page, page.locator('input[name=password]'), 'Add a show-password toggle');
  const raw = fs.readdirSync(NOTES).map((f) => fs.readFileSync(path.join(NOTES, f), 'utf8')).join('\n');
  for (const s of ['dana.private', 'correct-horse', 'sk-live', 'A1b2C3d4']) expect(raw).not.toContain(s);
  // the echoed name is ordinary visible page text, so it can appear; inputs themselves cannot
  await page.getByRole('link', { name: 'Shop' }).click();
  await expectPinOn(page.locator(`${W} .pin`), page.locator('h1'));
});

// Real Claude Code run (costs tokens): PINLEON_CLAUDE=1 npx playwright test react -g "Claude"
test('React + Claude: /pinleon:fix changes the code, HMR shows it, the pin turns Fixed, all without a reload', async ({ page }) => {
  test.skip(!process.env.PINLEON_CLAUDE, 'set PINLEON_CLAUDE=1 to run the real Claude Code test');
  test.setTimeout(15 * 60 * 1000);
  const backup = fs.mkdtempSync('/tmp/pinleon-react-src-');
  fs.cpSync(path.join(APP, 'src'), path.join(backup, 'src'), { recursive: true });
  fs.copyFileSync(path.join(APP, 'vite.config.js'), path.join(backup, 'vite.config.js'));
  try {
    await page.goto('/');
    const price = page.locator('[data-testid=product-oats] span').filter({ hasText: '€' });
    const before = await price.evaluate((e) => getComputedStyle(e).color);
    expect(before).toBe('rgb(217, 217, 217)');
    await addNote(page, price, 'The price is almost invisible. Make it dark and readable.');
    await page.evaluate(() => (window.__noReload = true)); // survives HMR, not a reload
    const { spawn } = await import('node:child_process');
    const T = 'mcp__plugin_pinleon_pinleon__';
    const r = await new Promise((resolve) => {
      const p = spawn('claude', ['-p', '/pinleon:fix', '--plugin-dir', path.resolve('plugin'), '--permission-mode', 'acceptEdits', '--output-format', 'json',
        '--allowedTools', `${T}list_notes`, `${T}get_note`, `${T}update_note`, 'Read', 'Edit', 'Grep', 'Glob'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (c) => (out += c));
      p.on('exit', (code) => resolve({ code, out }));
    });
    fs.writeFileSync(path.join(SHOTS, 'claude-fix-react-output.json'), r.out);
    expect(r.code).toBe(0);
    await expect(page.locator(`${W} .pin`)).toHaveText('#1 Fixed', { timeout: 15000 });
    await expect.poll(() => price.evaluate((e) => getComputedStyle(e).color), { timeout: 15000 }).not.toBe(before);
    expect(await page.evaluate(() => window.__noReload)).toBe(true);
    await page.locator(`${W} .pin`).click();
    await page.screenshot({ path: path.join(SHOTS, '22-react-fixed-live.png') });
  } finally {
    try {
      fs.writeFileSync(path.join(SHOTS, 'claude-fix-react.diff'), (() => { try { execFileSync('diff', ['-ru', path.join(backup, 'src'), path.join(APP, 'src')]); return ''; } catch (d) { return String(d.stdout); } })());
    } catch {}
    fs.rmSync(path.join(APP, 'src'), { recursive: true });
    fs.cpSync(path.join(backup, 'src'), path.join(APP, 'src'), { recursive: true });
    fs.copyFileSync(path.join(backup, 'vite.config.js'), path.join(APP, 'vite.config.js'));
    fs.rmSync(backup, { recursive: true });
  }
});
