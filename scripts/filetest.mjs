import { chromium } from 'playwright-core';
const url = 'file:///' + process.cwd().replace(/\\/g, '/') + '/dist/index.html';
let browser;
for (const channel of ['chrome', 'msedge']) { try { browser = await chromium.launch({ channel, args: ['--use-angle=d3d11', '--enable-gpu'] }); console.log('prohlížeč:', channel); break; } catch {} }
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
page.on('pageerror', e => errs.push('pageerror ' + e.message));
await page.goto(url);
await page.waitForFunction(() => window.__kytice && window.__kytice.assets.get('rose'), null, { timeout: 30000 });
await page.waitForTimeout(6000);
const info = await page.evaluate(async () => {
  const k = window.__kytice;
  // vlastní obrázek přes worker
  const c = document.createElement('canvas'); c.width = 600; c.height = 800; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 800); x.strokeStyle = '#111'; x.lineWidth = 6;
  x.beginPath(); x.arc(300, 300, 120, 0, 7); x.moveTo(300, 420); x.lineTo(300, 760); x.stroke();
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  await k.uploadFile(new File([blob], 'k.png', { type: 'image/png' }));
  const a = k.assets.all().filter(a => a.kind === 'custom').pop();
  return { custom: a && a.paths.length, fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight) };
});
await page.waitForTimeout(4000);
await page.screenshot({ path: process.env.TEMP + '/kytice-file.png' });
console.log(JSON.stringify(info), '\nchyby:', errs.length ? errs : 'žádné');
await browser.close();
