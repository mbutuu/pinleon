// Records docs/demo.gif: a real session on a copy of demo/plain, including a real `claude -p /pinleon:fix`.
//   node scripts/record-demo.mjs /path/to/git-copy-of-demo-plain
// Frames are browser screenshots; scripts/make-gif.py adds the cursor and captions.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(process.argv[2] || '');
if (!fs.existsSync(path.join(DIR, '.pinleon/config.json'))) throw new Error('pass a copy of demo/plain');
const OUT = path.resolve('test-evidence/demo-frames');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(path.join(DIR, '.pinleon/notes'), { recursive: true, force: true });

const serve = spawn(process.execPath, ['demo/serve.js', DIR], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
const frames = [];
let cursor = [500, 300];
async function shot(ms, caption) {
  const file = path.join(OUT, String(frames.length).padStart(3, '0') + '.png');
  await page.screenshot({ path: file });
  frames.push({ file, ms, cursor: [...cursor], caption });
}
async function move(x, y, steps = 1) {
  cursor = [x, y];
  await page.mouse.move(x, y, { steps });
}
const W = 'pinleon-root';
try {
  await page.goto('http://localhost:5173/');
  await page.waitForTimeout(800);
  await shot(1400, 'Your app, running on localhost');

  const fab = await page.locator(`${W} .fab`).boundingBox();
  await move(fab.x + 26, fab.y + 26, 8);
  await shot(500, 'Click the chameleon');
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(150);
  await shot(900, 'Click the chameleon');

  const b = await page.locator('.cta').boundingBox();
  const x0 = b.x - 6, y0 = b.y - 6, x1 = b.x + b.width + 6, y1 = b.y + b.height + 6;
  await move(x0, y0, 10);
  await shot(400, 'Drag a box around the problem');
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await move(x0 + ((x1 - x0) * i) / 6, y0 + ((y1 - y0) * i) / 6, 2);
    await shot(110, 'Drag a box around the problem');
  }
  await page.mouse.up();
  await page.waitForTimeout(150);
  const words = 'The button label is cut off. Make it show the whole text.'.split(' ');
  for (let i = 0; i < words.length; i++) {
    await page.keyboard.type((i ? ' ' : '') + words[i]);
    if (i % 3 === 2 || i === words.length - 1) await shot(i === words.length - 1 ? 900 : 160, 'Say what should change');
  }
  const save = await page.locator(`${W} .composer .btn.pri`).boundingBox();
  await move(save.x + save.width / 2, save.y + save.height / 2, 6);
  await shot(400, 'Save');
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(400);
  await move(820, 420, 6);
  await shot(1600, 'A chameleon pin marks the spot');

  // the real thing
  await shot(1600, 'In Claude Code: /pinleon:fix');
  const T = 'mcp__plugin_pinleon_pinleon__';
  const claude = spawn('claude', ['-p', '/pinleon:fix', '--plugin-dir', path.resolve('plugin'), '--permission-mode', 'acceptEdits',
    '--allowedTools', `${T}list_notes`, `${T}get_note`, `${T}update_note`, 'Read', 'Edit', 'Grep', 'Glob'], { cwd: DIR, stdio: 'ignore' });
  let done = false;
  claude.on('exit', () => (done = true));
  const pin = page.locator(`${W} .pin`);
  let last = await pin.textContent();
  const t0 = Date.now();
  while (!done && Date.now() - t0 < 600000) {
    await page.waitForTimeout(250);
    const now = await pin.textContent();
    if (now !== last) {
      last = now;
      await shot(1500, now.includes('progress') ? 'Claude works on it: the pin turns blue' : 'Fixed: the pin turns green, no reload');
    }
  }
  await page.waitForTimeout(800);
  const now = await pin.textContent();
  if (now !== last) await shot(1500, 'Fixed: the pin turns green, no reload');
  const p = await pin.boundingBox();
  await move(p.x + p.width / 2, p.y + p.height / 2, 8);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(200);
  await shot(3200, "Claude's reply is on the pin");
  await page.reload();
  await page.waitForTimeout(800);
  await move(760, 460, 4);
  await shot(2600, 'Reload: the full label shows');
} finally {
  await browser.close();
  serve.kill();
}
fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify(frames, null, 1));
console.log(`${frames.length} frames in ${OUT}`);
