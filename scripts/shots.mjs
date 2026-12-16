// Screenshoty presetů a stylů (Playwright + systémový Edge/Chrome, nic se nestahuje).
// Použití: node scripts/shots.mjs [url] [výstupní složka] [režim: presets|styles|all]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const url = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || 'docs/screens';
const what = process.argv[4] || 'presets';
mkdirSync(out, { recursive: true });

let browser;
for (const channel of ['msedge', 'chrome']) {
  try { browser = await chromium.launch({ channel, args: ['--use-angle=d3d11', '--enable-gpu'] }); break; } catch { /* další */ }
}
if (!browser) throw new Error('Nenašel jsem Edge ani Chrome.');
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
await page.addInitScript(() => localStorage.clear());
await page.goto(url);
await page.waitForFunction(() => window.__kytice && window.__kytice.assets.get('rose'), null, { timeout: 30000 });
await page.waitForTimeout(2500);

const shot = async name => {
  await page.waitForTimeout(1800);
  await page.locator('#frame').screenshot({ path: `${out}/${name}.png` });
  console.log('✓', name);
};

if (what === 'presets' || what === 'all') {
  const ids = await page.evaluate(() => window.__kytice.presetIds);
  const flowers = ['rose', 'daisy', 'cactus', 'squares', 'lav', 'krokus', 'rose', 'daisy', 'krokus'];
  for (let i = 0; i < ids.length; i++) {
    await page.evaluate(([id, fl]) => {
      const k = window.__kytice;
      k.app.pickFlower(fl);
      k.applyPreset(id);
      k.app.select(null);
    }, [ids[i], flowers[i % flowers.length]]);
    await shot(`preset-${String(i + 1).padStart(2, '0')}-${ids[i]}`);
  }
}
if (what === 'styles' || what === 'all') {
  const st = await page.evaluate(() => window.__kytice.styleIds);
  for (const kind of ['line', 'area', 'bg']) {
    for (const id of st[kind]) {
      await page.evaluate(([kind, id]) => {
        const k = window.__kytice;
        k.app.pickFlower('daisy');
        k.store.update(s => {
          if (kind !== 'line') s.line.style = 'original';
          if (kind === 'bg') s.area.style = 'none';
          s[kind].style = id; s[kind].on = true;
        });
        k.app.rebuild();
      }, [kind, id]);
      await shot(`style-${kind}-${id}`);
    }
  }
}
if (what === 'ui') {
  await page.screenshot({ path: `${out}/ui-editor.png` });
  console.log('✓ ui-editor');
}
console.log(errors.length ? 'Chyby v konzoli:\n' + errors.join('\n') : 'Konzole bez chyb.');
await browser.close();
