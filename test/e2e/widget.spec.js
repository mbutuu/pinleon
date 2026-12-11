// @ts-check
// Stage 2 browser checks for the widget against demo/plain (served by demo/serve.js).
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const NOTES = path.resolve('demo/plain/.pinleon/notes');
const SHOTS = path.resolve('test-evidence');
fs.mkdirSync(SHOTS, { recursive: true });

function clearNotes() {
  fs.mkdirSync(NOTES, { recursive: true });
  for (const f of fs.readdirSync(NOTES)) fs.unlinkSync(path.join(NOTES, f));
}
function readNotes() {
  return fs.readdirSync(NOTES).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(NOTES, f), 'utf8')));
}
const W = 'pinleon-root';

/** Click the chameleon, then drag a box slightly larger than the target. */
async function drawAround(page, target, pad = 4) {
  const b = await target.boundingBox();
  await page.locator(`${W} .fab`).click();
  await expect(page.locator(`${W} .ov`)).toBeVisible();
  await page.mouse.move(b.x - pad, b.y - pad);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await page.mouse.move(b.x + b.width + pad, b.y + b.height + pad, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(`${W} .composer textarea`)).toBeFocused();
}
async function addNote(page, target, comment) {
  await drawAround(page, target);
  await page.keyboard.type(comment);
  await page.locator(`${W} .composer .btn.pri`).click();
  await expect(page.locator(`${W} .composer`)).toHaveCount(0);
}
/** The pin sits just above the top-left corner of the drawn box (box = target + 4px padding). */
async function expectPinOn(page, pin, target) {
  await expect(pin).toBeVisible();
  const p = await pin.boundingBox();
  const t = await target.boundingBox();
  expect(Math.abs(p.x - (t.x - 4 - 2))).toBeLessThan(6);
  expect(Math.abs(p.y + p.height - Math.max(t.y - 4, 26) + 3)).toBeLessThan(6);
}

test.beforeEach(() => clearNotes());

test('draw, comment, reload: pin stays on the element (desktop and mobile)', async ({ page }) => {
  await page.goto('/');
  const cta = page.locator('.cta');
  await addNote(page, cta, 'The button label is cut off. Let it show the full text.');

  const [n] = readNotes();
  expect(n.status).toBe('open');
  expect(n.seq).toBe(1);
  expect(n.target.tag).toBe('button');
  expect(n.target.text).toBe('Start exploring nearby trails today');
  expect(n.page.url).toBe('/');
  expect(n.page.origin).toBe('http://localhost:5173');
  expect(document_selector_ok(n.target.selector)).toBe(true);
  expect(n.target.styles['text-overflow']).toBe('ellipsis');
  expect(n.target.boxRelative.x).toBeLessThan(0);

  const pin = page.locator(`${W} .pin`);
  await expect(pin).toHaveText('#1 Open');
  await expectPinOn(page, pin, cta);
  await page.screenshot({ path: path.join(SHOTS, '01-desktop-pin.png') });

  await page.reload();
  await expectPinOn(page, page.locator(`${W} .pin`), cta);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expectPinOn(page, page.locator(`${W} .pin`), cta);
  await page.screenshot({ path: path.join(SHOTS, '02-mobile-pin.png') });

  // scrolling moves the pin with the element
  await page.evaluate(() => window.scrollTo(0, 60));
  await page.waitForTimeout(100);
  await expectPinOn(page, page.locator(`${W} .pin`), cta);
});

function document_selector_ok(sel) {
  return typeof sel === 'string' && sel.length > 0 && sel.length < 300;
}

test('the site does not react to clicks or keys while drawing; Esc cancels', async ({ page }) => {
  await page.goto('/');
  await page.locator(`${W} .fab`).click();
  await page.keyboard.press('g');
  await page.mouse.click(10, 10); // where the brand link is
  const settings = page.locator('.top nav a[href="/settings"]');
  await settings.click({ force: true });
  expect(await page.evaluate(() => document.body.dataset.shortcut || '0')).toBe('0');
  expect(new URL(page.url()).pathname).toBe('/');
  // the click above was read as a click-to-select, so a composer is open: Esc cancels everything
  await page.keyboard.press('Escape');
  await expect(page.locator(`${W} .ov`)).toHaveCount(0);
  await expect(page.locator(`${W} .composer`)).toHaveCount(0);
  // the site works again afterwards
  await page.keyboard.press('g');
  expect(await page.evaluate(() => document.body.dataset.shortcut)).toBe('1');
  expect(readNotes()).toHaveLength(0);
});

test('route changes: pins show only on their own page', async ({ page }) => {
  await page.goto('/');
  await addNote(page, page.locator('[data-testid=trail-falls] h2'), 'Make the trail titles larger');
  await expect(page.locator(`${W} .pin`)).toHaveCount(1);
  await page.locator('.top nav a[href="/settings"]').click();
  await expect(page.locator(`${W} .pin`)).toHaveCount(0);
  await page.goBack();
  await expectPinOn(page, page.locator(`${W} .pin`), page.locator('[data-testid=trail-falls] h2'));
});

test('typed form values, passwords and hidden tokens never reach .pinleon', async ({ page }) => {
  await page.goto('/settings');
  await page.fill('input[name=email]', 'secret-user@example.com');
  await page.fill('input[name=password]', 'hunter2-SuperSecret');
  await page.fill('textarea[name=bio]', 'my private bio text');
  await addNote(page, page.locator('form.settings'), 'Too much space between fields');
  await addNote(page, page.locator('input[name=password]'), 'Show a strength meter');
  const raw = fs.readdirSync(NOTES).map((f) => fs.readFileSync(path.join(NOTES, f), 'utf8')).join('\n');
  for (const secret of ['secret-user@example.com', 'hunter2', 'SuperSecret', 'my private bio', 'eyJhbGciOiJIUzI1NiJ9', 'c2lnbmF0dXJl']) expect(raw).not.toContain(secret);
  const form = readNotes().find((n) => n.target.tag === 'form');
  expect(form.target.html).toContain('name="password"');
  expect(form.target.html).not.toMatch(/value=/);
});

test('detached notes are listed, never pinned in the wrong place', async ({ page }) => {
  await page.goto('/');
  await addNote(page, page.locator('[data-testid=trail-lake]'), 'Add a photo to this card');
  await expect(page.locator(`${W} .pin`)).toHaveCount(1);
  // the element disappears (e.g. data changed)
  await page.evaluate(() => document.querySelector('[data-testid=trail-lake]').remove());
  await expect(page.locator(`${W} .pin`)).toHaveCount(0);
  await expect(page.locator(`${W} .cnt`)).toHaveClass(/warn/);
  await page.locator(`${W} .cnt`).click();
  await expect(page.locator(`${W} .panel`)).toContainText('Detached (1)');
  await expect(page.locator(`${W} .panel`)).toContainText('Add a photo to this card');
  await page.screenshot({ path: path.join(SHOTS, '03-detached-list.png') });
  // a different element in the same position must not inherit the pin
  await page.evaluate(() => {
    const grid = document.querySelector('.grid');
    const a = document.createElement('article');
    a.className = 'card';
    a.innerHTML = '<h2>Brand new trail</h2><p>Completely different content here.</p>';
    grid.append(a);
  });
  await page.waitForTimeout(400);
  await expect(page.locator(`${W} .pin`)).toHaveCount(0);
});

test('status changes on disk reach the pin without a reload; reply, edit, reopen, delete', async ({ page }) => {
  await page.goto('/');
  await addNote(page, page.locator('.cta'), 'Label is cut off');
  const pin = page.locator(`${W} .pin`);
  await expect(pin).toHaveText('#1 Open');
  // what update_note will do in stage 3: rewrite the file
  const [n] = readNotes();
  n.status = 'fixed';
  n.reply = 'Removed the fixed width so the label fits.';
  fs.writeFileSync(path.join(NOTES, n.id + '.json'), JSON.stringify(n));
  await expect(pin).toHaveText('#1 Fixed', { timeout: 5000 });
  await pin.click();
  const card = page.locator(`${W} .card`);
  await expect(card).toContainText('Removed the fixed width');
  await expect(card.locator('.chip')).toHaveText('Fixed');
  await page.screenshot({ path: path.join(SHOTS, '04-fixed-card.png') });

  await card.getByRole('button', { name: 'Reopen' }).click();
  await expect(pin).toHaveText('#1 Open');
  await card.getByRole('button', { name: 'Edit' }).click();
  await card.locator('textarea').fill('Label is cut off on all widths');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => readNotes()[0].comment).toBe('Label is cut off on all widths');
  await card.getByRole('button', { name: 'Delete' }).click();
  await card.getByRole('button', { name: 'Really delete?' }).click();
  await expect(pin).toHaveCount(0);
  await expect.poll(() => readNotes().length).toBe(0);
});

test('the chameleon drags (with a click threshold), stays on screen and remembers its place', async ({ page }) => {
  await page.goto('/');
  const fab = page.locator(`${W} .fab`);
  const a = await fab.boundingBox();
  await page.mouse.move(a.x + 26, a.y + 26);
  await page.mouse.down();
  await page.mouse.move(a.x + 28, a.y + 27); // below threshold
  await page.mouse.move(a.x + 26 - 300, a.y + 26 - 200, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(`${W} .ov`)).toHaveCount(0); // a drag is not a click
  const b = await fab.boundingBox();
  expect(Math.round(a.x - b.x)).toBe(300);
  await page.reload();
  const c = await fab.boundingBox();
  expect(Math.abs(c.x - b.x)).toBeLessThan(2);
  // shrink the window: still fully visible
  await page.setViewportSize({ width: 360, height: 400 });
  const d = await fab.boundingBox();
  expect(d.x).toBeGreaterThanOrEqual(0);
  expect(d.x + d.width).toBeLessThanOrEqual(360);
  expect(d.y + d.height).toBeLessThanOrEqual(400);
  // a plain click enters draw mode
  await fab.click();
  await expect(page.locator(`${W} .ov`)).toBeVisible();
});

test('site CSS does not leak into the widget', async ({ page }) => {
  await page.goto('/');
  // the demo sets `button { all: unset }`, `svg { width: 100px !important }`, serif body font
  const fab = page.locator(`${W} .fab`);
  const box = await fab.boundingBox();
  expect(Math.round(box.width)).toBe(52);
  const svgW = await fab.locator('svg').evaluate((s) => s.getBoundingClientRect().width);
  expect(svgW).toBeLessThan(50);
  const font = await page.locator(`${W} .cnt`).evaluate((e) => getComputedStyle(e).fontFamily);
  expect(font).not.toContain('Georgia');
});

test('offline server: the widget says so instead of pretending to save', async ({ page }) => {
  await page.route('http://127.0.0.1:4747/api/**', (r) => r.abort());
  await page.goto('/');
  await expect(page.locator(`${W} .cnt`)).toHaveText('!');
  await page.locator(`${W} .fab`).click();
  await expect(page.locator(`${W} .panel`)).toContainText("Can't reach the pinleon server");
  await page.screenshot({ path: path.join(SHOTS, '05-offline.png') });
});
