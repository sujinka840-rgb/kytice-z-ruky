import './fonts.css'; // latin + latin-ext z @fontsource (scripts/gen-fonts.mjs)
import './style.css';

import { Store, State, defaultState, normalize, aspectOf, ASPECTS, uid, FlowerObj, WISH_FONTS } from './state';
import { Assets, DEFAULT_EXTRACT, PRESETS as FLOWER_PRESETS } from './assets';
import { Renderer, flowerMatrix } from './render/renderer';
import { buildPanel, AppApi } from './ui/panel';
import { h, chips } from './ui/controls';
import { PRESETS, applyPreset, variation, loadUserPresets, saveUserPreset, deleteUserPreset, applyUserPreset } from './presets';
import { buildTimeline, Timeline } from './anim';
import { encode, decode, customsOf } from './share/codec';
import { shortEnabled, saveShort, loadShort } from './share/short';
import { exportPng, exportWebm, copyImage, exportSize } from './export/export';
import { STYLES, COMMON } from './layers/registry';
import { defaults, vary } from './schema';
import { mulberry } from './layers/line/util';
import type { ExtractOpts } from './extract/types';
import type { LayerKind } from './layers/types';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const params = new URLSearchParams(location.search);
const KIOSK = params.has('kiosk');
const AUTOSAVE = 'kytice-z-ruky:v1';

// ---------- stav ----------
const assets = new Assets();
const store = new Store(applyPreset(defaultState(), PRESETS[0]));
let renderer: Renderer;
let mode: 'edit' | 'view' | 'gift' | 'kiosk' = KIOSK ? 'kiosk' : 'edit';
let playStart = -1;
let timeline: Timeline | null = null;
let dirty = true;
let draftUntil = 0;
const mouse = { x: -1e4, y: -1e4, amp: 0, inside: false };
let lastInput = performance.now();

// ---------- toast ----------
let toastT = 0;
function toast(msg: string, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => t.classList.remove('on'), ms);
}

// ---------- assety ----------
function ensureAssets(s: State) {
  for (const f of s.flowers) {
    if (!assets.get(f.src) && FLOWER_PRESETS.some(p => p.key === f.src)) assets.load(f.src).catch(e => toast(String(e.message || e)));
  }
}
assets.onChange = () => { dirty = true; };
const allLoaded = (s: State) => s.flowers.every(f => assets.get(f.src));

// ---------- app API pro panel ----------
const app: AppApi = {
  store, assets,
  selected: null,
  bouquet: false,
  activePreset: PRESETS[0].id,
  closed: new Set(['extract', 'fx', 'anim', 'wish']),
  select(u) { app.selected = u; rebuild(); dirty = true; },
  toast,
  pickFlower(key) {
    if (app.bouquet) {
      store.update(s => { s.flowers.push({ uid: uid(), src: key, x: 0.5, y: 0.5, rot: 0, s: 0.8 }); }, false);
      arrange(false);
      store.commit();
    } else {
      store.update(s => {
        const keep = s.flowers.length === 1 ? s.flowers[0] : null;
        s.flowers = [{ uid: uid(), src: key, x: keep?.x ?? 0.5, y: keep?.y ?? 0.47, rot: keep?.rot ?? 0, s: keep?.s ?? 0.92 }];
      });
    }
    ensureAssets(store.get());
    app.selected = null;
    rebuild();
  },
  removeFlower(u) {
    store.update(s => { s.flowers = s.flowers.filter(f => f.uid !== u); });
    if (app.selected === u) app.selected = null;
    rebuild();
  },
  moveFlower(u, dir) {
    store.update(s => {
      const i = s.flowers.findIndex(f => f.uid === u), j = i + dir;
      if (i < 0 || j < 0 || j >= s.flowers.length) return;
      [s.flowers[i], s.flowers[j]] = [s.flowers[j], s.flowers[i]];
    });
    rebuild();
  },
  duplicateFlower(u) {
    store.update(s => {
      const f = s.flowers.find(x => x.uid === u);
      if (f) s.flowers.push({ ...f, uid: uid(), x: f.x + 0.06, rot: f.rot + 0.12 });
    });
    rebuild();
  },
  arrange() { arrange(true); rebuild(); },
  upload() { $<HTMLInputElement>('#file').click(); },
  reextract(id, opts) { reextract(id, opts); },
  play,
  variation() { store.replace(variation(store.get())); app.activePreset = null; rebuild(); },
  randomLayer(kind) { randomLayer(kind); },
  applyPreset(id) {
    if (id.startsWith('u:')) {
      const u = loadUserPresets().find(x => x.id === id);
      if (!u) return;
      store.replace(applyUserPreset(store.get(), u));
    } else {
      const p = PRESETS.find(x => x.id === id);
      if (!p) return;
      store.replace(applyPreset(store.get(), p));
    }
    app.activePreset = id;
    rebuild();
    if (mode !== 'edit') play();
  },
  saveUserPreset() {
    const n = loadUserPresets().length + 1;
    const name = prompt('Název presetu:', 'Můj preset ' + n)?.trim();
    if (!name) return;
    const exists = loadUserPresets().some(p => p.name.toLowerCase() === name.toLowerCase());
    if (exists && !confirm(`Preset „${name}“ už existuje. Přepsat?`)) return;
    try {
      const p = saveUserPreset(store.get(), name.slice(0, 40));
      app.activePreset = p.id;
      toast(`Preset „${p.name}“ uložen.`);
    } catch { toast('Preset se nepodařilo uložit (plná paměť prohlížeče).', 4000); }
    rebuild();
  },
  deleteUserPreset(id) {
    const p = loadUserPresets().find(x => x.id === id);
    if (!p || !confirm(`Smazat preset „${p.name}“?`)) return;
    deleteUserPreset(id);
    if (app.activePreset === id) app.activePreset = null;
    rebuild();
  },
  exportPng: doExportPng,
  exportWebm: doExportWebm,
  copyLink,
  async copyImage() {
    try { await copyImage(renderer, store.get(), assets, now()); toast('Obrázek je ve schránce.'); }
    catch { toast('Schránka obrázek nepřijala – použij export PNG.'); }
  },
  setBouquet(on) { app.bouquet = on; rebuild(); },
  reset() {
    const s = applyPreset(defaultState(), PRESETS[0]);
    store.replace(s);
    app.selected = null; app.activePreset = PRESETS[0].id;
    ensureAssets(s); rebuild();
  },
  rebuild,
};

function rebuild() {
  if (mode === 'gift' || mode === 'kiosk') return;
  buildPanel($('#panel'), app);
  buildBar();
}

function arrange(commit: boolean) {
  store.update(s => {
    const n = s.flowers.length;
    if (n < 1) return;
    const a = aspectOf(s.aspect);
    const sc = Math.max(0.5, 1.02 - 0.06 * (n - 1));
    const spread = Math.min(0.6, 0.13 * (n - 1));
    s.flowers.forEach((f, i) => {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5;
      const rot = t * spread * 2 + (n > 1 ? (((i * 37) % 7) / 7 - 0.5) * 0.08 : 0);
      const len = sc * 0.5;
      f.rot = rot;
      f.s = sc * (1 - Math.abs(t) * 0.18);
      f.x = 0.5 + (Math.sin(rot) * len * a.h) / a.w;
      f.y = 0.96 - Math.cos(rot) * len - (1 - Math.abs(t) * 2) * 0.02;
    });
  }, commit);
}

function randomLayer(kind: LayerKind) {
  const s: State = JSON.parse(JSON.stringify(store.get()));
  const r = mulberry((Math.random() * 1e9) | 0);
  const pool = STYLES[kind].filter(x => x.id !== 'none');
  const st = pool[Math.floor(r() * pool.length)];
  s[kind].style = st.id;
  s[kind].p[st.id] = vary(st.params, defaults(st.params), r, 0.3);
  s[kind].common = vary(COMMON[kind], s[kind].common, r, 0.15);
  store.replace(s);
  app.activePreset = null;
  rebuild();
}

// ---------- extrakce ----------
let reT = 0;
function reextract(id: string, opts: ExtractOpts) {
  clearTimeout(reT);
  reT = window.setTimeout(async () => {
    try {
      const a = await assets.reextract(id, opts);
      toast(`Extrakce: ${a.paths.length} tahů · ${Math.round(a.ms)} ms`, 1500);
      rebuild();
    } catch (e) { toast((e as Error).message); }
  }, 120);
}

async function uploadFile(file: File) {
  if (!file.type.startsWith('image/')) { toast('To není obrázek.'); return; }
  $('#loading').textContent = 'Čtu kresbu…';
  $('#loading').classList.add('on');
  try {
    const n = assets.all().filter(a => a.kind === 'custom').length + 1;
    const a = await assets.addFromImage(file, `Vlastní ${n}`, { ...DEFAULT_EXTRACT, erase: [] });
    const f: FlowerObj = { uid: uid(), src: a.id, x: 0.5, y: 0.47, rot: 0, s: 0.92 };
    if (app.bouquet) { store.update(s => { s.flowers.push(f); }, false); arrange(false); store.commit(); }
    else store.update(s => { s.flowers = [f]; });
    app.selected = f.uid;
    app.closed.delete('extract');
    rebuild();
    toast(`${a.mode === 'photo' ? 'Fotka kytky' : 'Kresba'}: ${a.paths.length} tahů za ${Math.round(a.ms)} ms`);
  } catch (e) {
    toast((e as Error).message || 'Obrázek se nepodařilo zpracovat.', 4000);
  } finally {
    $('#loading').classList.remove('on');
  }
}

// ---------- animace ----------
function now() { return performance.now() / 1000; }
function play() {
  const s = store.get();
  ensureAssets(s);
  const go = () => {
    timeline = buildTimeline(s, assets);
    playStart = now();
    $('#giftUi').hidden = true;
  };
  if (allLoaded(s)) go();
  else {
    const wait = () => { if (allLoaded(store.get())) go(); else setTimeout(wait, 60); };
    wait();
  }
}
function animT(): number {
  if (playStart < 0 || !timeline) return Infinity;
  const t = now() - playStart;
  if (t > timeline.total) {
    playStart = -1;
    if (mode === 'gift') $('#giftUi').hidden = false;
    return Infinity;
  }
  return t;
}

// ---------- layout ----------
const glCanvas = $<HTMLCanvasElement>('#gl');
const overlay = $<HTMLCanvasElement>('#overlay');
const frame = $('#frame');
const stage = $('#stage');
let css = { w: 400, h: 500 };
function layout() {
  const s = store.get();
  const a = aspectOf(s.aspect);
  const pad = mode === 'edit' ? 56 : mode === 'view' ? 24 : 0;
  const bw = stage.clientWidth - pad * 2, bh = stage.clientHeight - pad * 2 - (mode === 'edit' ? 40 : 0);
  const k = Math.min(bw / a.w, bh / a.h);
  css = { w: Math.max(50, Math.floor(a.w * k)), h: Math.max(50, Math.floor(a.h * k)) };
  frame.style.width = css.w + 'px';
  frame.style.height = css.h + 'px';
  frame.style.marginTop = mode === 'edit' ? '-20px' : '0';
  const dpr = Math.min(2, devicePixelRatio || 1);
  overlay.width = Math.round(css.w * dpr);
  overlay.height = Math.round(css.h * dpr);
  dirty = true;
}
function renderSize(): { W: number; H: number } {
  const s = store.get();
  const a = aspectOf(s.aspect);
  const dpr = Math.min(2, devicePixelRatio || 1);
  let W = Math.round(css.w * dpr), H = Math.round(css.h * dpr);
  // náhled nejvýš v rozlišení 1× (výkon), při tažení slideru nižší
  const cap = Math.min(1, a.w / W);
  W = Math.round(W * cap); H = Math.round(H * cap);
  if (performance.now() < draftUntil) { W = Math.round(W * 0.6); H = Math.round(H * 0.6); }
  return { W: Math.max(32, W), H: Math.max(32, H) };
}
new ResizeObserver(layout).observe(stage);

// ---------- výpadek grafiky ----------
// Ovladač nebo Chrome může GPU kontext shodit (uspání, přepnutí displeje, přetížení).
// Místo zamrznutí počkáme na obnovu a renderer postavíme znovu.
let glLost = false;
glCanvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  glLost = true;
  toast('Grafika na chvíli vypadla, obnovuji…', 6000);
  setTimeout(() => {
    if (glLost) toast('Grafika se neobnovila. Ulož si odkaz, úplně zavři Chrome (i z lišty u hodin) a otevři ho znovu.', 15000);
  }, 5000);
});
glCanvas.addEventListener('webglcontextrestored', () => {
  try {
    renderer = new Renderer(glCanvas);
    glLost = false;
    dirty = true;
    toast('Grafika je zpátky.');
  } catch (err) { console.error(err); }
});

// ---------- smyčka ----------
let lastFrame = 0;
function loop() {
  requestAnimationFrame(loop);
  const t = performance.now();
  if (glLost) return;
  // plných 60 fps jen když se něco děje (animace, tažení, myš); v klidu stačí 30 na „dýchání“
  const at = animT();
  const busy = dirty || at !== Infinity || mouse.amp > 0.02 || t < draftUntil;
  if (t - lastFrame < (busy ? 15 : 32)) return;
  lastFrame = t;
  // doznívání; dokud je kurzor nad plátnem (mimo editor), efekt pod ním zůstává aspoň slabě
  mouse.amp = Math.max(mouse.amp * 0.975, mouse.inside && mode !== 'edit' ? 0.45 : 0);
  const s = store.get();
  const { W, H } = renderSize();
  if (glCanvas.width !== W || glCanvas.height !== H) { glCanvas.width = W; glCanvas.height = H; }
  const mx = (mouse.x / css.w) * W, my = (mouse.y / css.h) * H;
  try {
    renderer.render({ s, assets, W, H, time: now(), t: at, tl: timeline, mouse: { x: mx, y: my, amp: mouse.amp }, draft: performance.now() < draftUntil });
    if (renderer.error) console.warn(renderer.error);
  } catch (e) { console.error(e); }
  drawOverlay();
  const loading = s.flowers.some(f => !assets.get(f.src));
  $('#loading').classList.toggle('on', loading);
  if (loading) $('#loading').textContent = 'Načítám kytici…';
  dirty = false;
  if (KIOSK) kioskTick();
}

// ---------- overlay: výběr, posun, otočení, měřítko ----------
const bboxCache = new Map<string, [number, number, number, number]>();
function contentBox(id: string): [number, number, number, number] | null {
  const a = assets.get(id);
  if (!a) return null;
  const k = `${a.id}.${a.ver}`;
  const hit = bboxCache.get(k);
  if (hit) return hit;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of a.paths) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  if (x1 < x0) { x0 = 0; y0 = 0; x1 = a.w; y1 = a.h; }
  const b: [number, number, number, number] = [x0 - 4, y0 - 4, x1 + 4, y1 + 4];
  bboxCache.set(k, b);
  return b;
}
function corners(f: FlowerObj): { pts: DOMPoint[]; m: DOMMatrix } | null {
  const a = assets.get(f.src);
  const b = contentBox(f.src);
  if (!a || !b) return null;
  const m = flowerMatrix(f, a, css.w, css.h);
  const pts = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
  return { pts, m };
}
function wishBox(): [number, number, number, number] | null {
  const w = store.get().wish;
  if (!w.on || !String(w.text).trim()) return null;
  const c = overlay.getContext('2d')!;
  const size = (w.size as number) * (Math.min(css.w, css.h) / 1080);
  c.font = `${size}px ${WISH_FONTS.find(x => x.v === w.font)?.css}`;
  const lines = String(w.text).split('\n');
  const wd = Math.max(...lines.map(l => c.measureText(l).width));
  const hgt = size * 1.12 * lines.length;
  const x = (w.x as number) * css.w, y = (w.y as number) * css.h;
  const x0 = w.align === 'left' ? x : w.align === 'right' ? x - wd : x - wd / 2;
  return [x0 - 6, y - hgt - 4, x0 + wd + 6, y + size * 0.15];
}
function drawOverlay() {
  const c = overlay.getContext('2d')!;
  const dpr = overlay.width / css.w;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, overlay.width, overlay.height);
  if (mode !== 'edit') return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = store.get();
  c.lineWidth = 1;
  for (const f of s.flowers) {
    const sel = f.uid === app.selected;
    if (!sel && f.uid !== hoverUid) continue;
    const q = corners(f);
    if (!q) continue;
    c.strokeStyle = 'rgba(233,230,223,.9)';
    c.setLineDash(sel ? [] : [3, 3]);
    c.beginPath();
    q.pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.closePath();
    c.stroke();
    c.setLineDash([]);
    if (sel) {
      c.fillStyle = '#e9e6df';
      c.strokeStyle = '#050506';
      for (const p of q.pts) { c.fillRect(p.x - 4, p.y - 4, 8, 8); c.strokeRect(p.x - 4, p.y - 4, 8, 8); }
      const r = rotHandle(q.pts);
      c.beginPath(); c.moveTo((q.pts[0].x + q.pts[1].x) / 2, (q.pts[0].y + q.pts[1].y) / 2); c.lineTo(r.x, r.y); c.strokeStyle = 'rgba(233,230,223,.9)'; c.stroke();
      c.beginPath(); c.arc(r.x, r.y, 5, 0, 7); c.fill(); c.strokeStyle = '#050506'; c.stroke();
    }
  }
  if (hoverWish || dragMode === 'wish') {
    const b = wishBox();
    if (b) { c.strokeStyle = 'rgba(233,230,223,.8)'; c.setLineDash([3, 3]); c.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); c.setLineDash([]); }
  }
}
function rotHandle(p: DOMPoint[]) {
  const mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
  const cx = (p[0].x + p[2].x) / 2, cy = (p[0].y + p[2].y) / 2;
  const dx = mx - cx, dy = my - cy, l = Math.hypot(dx, dy) || 1;
  return { x: mx + (dx / l) * 26, y: my + (dy / l) * 26 };
}
function hitFlower(x: number, y: number): FlowerObj | null {
  const s = store.get();
  for (let i = s.flowers.length - 1; i >= 0; i--) {
    const f = s.flowers[i];
    const q = corners(f);
    if (!q) continue;
    const loc = q.m.inverse().transformPoint(new DOMPoint(x, y));
    const b = contentBox(f.src)!;
    if (loc.x >= b[0] && loc.x <= b[2] && loc.y >= b[1] && loc.y <= b[3]) return f;
  }
  return null;
}
let dragMode: '' | 'move' | 'scale' | 'rot' | 'wish' = '';
let hoverUid: string | null = null;
let hoverWish = false;
let dragStart: { x: number; y: number; f?: FlowerObj; wx?: number; wy?: number } = { x: 0, y: 0 };
function localPos(e: PointerEvent) { const r = overlay.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
overlay.addEventListener('pointerdown', e => {
  lastInput = performance.now();
  const p = localPos(e);
  if (mode !== 'edit') { mouse.x = p.x; mouse.y = p.y; mouse.amp = 1; return; }
  const s = store.get();
  const sel = s.flowers.find(f => f.uid === app.selected);
  dragMode = '';
  if (sel) {
    const q = corners(sel);
    if (q) {
      const r = rotHandle(q.pts);
      if (Math.hypot(p.x - r.x, p.y - r.y) < 10) dragMode = 'rot';
      else if (q.pts.some(c => Math.hypot(p.x - c.x, p.y - c.y) < 9)) dragMode = 'scale';
      if (dragMode) dragStart = { x: p.x, y: p.y, f: { ...sel } };
    }
  }
  if (!dragMode) {
    const wb = wishBox();
    if (wb && p.x >= wb[0] && p.x <= wb[2] && p.y >= wb[1] && p.y <= wb[3]) {
      dragMode = 'wish';
      dragStart = { x: p.x, y: p.y, wx: s.wish.x as number, wy: s.wish.y as number };
    }
  }
  if (!dragMode) {
    const f = hitFlower(p.x, p.y);
    if (f) {
      if (app.selected !== f.uid) { app.selected = f.uid; rebuild(); }
      dragMode = 'move';
      dragStart = { x: p.x, y: p.y, f: { ...f } };
    } else if (app.selected) { app.selected = null; rebuild(); }
  }
  if (dragMode) overlay.setPointerCapture(e.pointerId);
});
overlay.addEventListener('pointermove', e => {
  const p = localPos(e);
  if (mode !== 'edit') {
    const dm = Math.hypot(p.x - mouse.x, p.y - mouse.y);
    mouse.amp = Math.min(1, mouse.amp + Math.min(0.3, 0.03 + dm * 0.02));
    mouse.inside = true;
    mouse.x = p.x; mouse.y = p.y;
    lastInput = performance.now();
    return;
  }
  if (!dragMode) {
    const f = hitFlower(p.x, p.y);
    hoverUid = f?.uid || null;
    const wb = wishBox();
    hoverWish = !!wb && p.x >= wb[0] && p.x <= wb[2] && p.y >= wb[1] && p.y <= wb[3];
    overlay.style.cursor = hoverWish || f ? 'move' : 'default';
    return;
  }
  const d = dragStart;
  store.update(s => {
    if (dragMode === 'wish') {
      s.wish.x = Math.min(1, Math.max(0, d.wx! + (p.x - d.x) / css.w));
      s.wish.y = Math.min(1, Math.max(0, d.wy! + (p.y - d.y) / css.h));
      return;
    }
    const f = s.flowers.find(x => x.uid === d.f!.uid);
    if (!f) return;
    const cx = d.f!.x * css.w, cy = d.f!.y * css.h;
    if (dragMode === 'move') { f.x = d.f!.x + (p.x - d.x) / css.w; f.y = d.f!.y + (p.y - d.y) / css.h; }
    else if (dragMode === 'scale') {
      const r0 = Math.hypot(d.x - cx, d.y - cy) || 1, r1 = Math.hypot(p.x - cx, p.y - cy);
      f.s = Math.min(3, Math.max(0.08, d.f!.s * (r1 / r0)));
    } else if (dragMode === 'rot') {
      const a0 = Math.atan2(d.y - cy, d.x - cx), a1 = Math.atan2(p.y - cy, p.x - cx);
      let r = d.f!.rot + a1 - a0;
      if (e.shiftKey) r = Math.round(r / (Math.PI / 12)) * (Math.PI / 12);
      f.rot = r;
    }
  }, false);
});
overlay.addEventListener('pointerup', () => {
  if (dragMode) { store.commit(); dragMode = ''; rebuild(); }
});
overlay.addEventListener('pointerleave', () => { hoverUid = null; hoverWish = false; mouse.inside = false; });

// ---------- spodní pruh ----------
function buildBar() {
  const s = store.get();
  const bar = $('#bar');
  bar.innerHTML = '';
  const inn = h('div', { class: 'in' });
  const b1 = h('button', { type: 'button', class: 'act', title: 'P' }, 'Přehrát');
  b1.addEventListener('click', play);
  const b2 = h('button', { type: 'button', class: 'act', title: 'Space' }, 'Nová variace');
  b2.addEventListener('click', () => app.variation());
  const asp = chips(ASPECTS.map(a => ({ v: a.v, label: a.label })), s.aspect, v => { store.update(st => { st.aspect = v as State['aspect']; }); rebuild(); });
  const res = chips([{ v: '1', label: '1×' }, { v: '2', label: '2×' }, { v: '4', label: '4×' }], String(s.res), v => { store.update(st => { st.res = +v as 1 | 2 | 4; }); buildBar(); });
  const ex = exportSize(s, s.res, renderer ? renderer.gl.maxTex : 8192);
  const ro = h('span', { class: 'readout' }, `${ex.W} × ${ex.H} px`);
  const b3 = h('button', { type: 'button', class: 'act', title: 'Ctrl+S' }, 'PNG');
  b3.addEventListener('click', () => doExportPng(store.get().res));
  inn.append(b1, b2, asp, res, ro, b3);
  bar.append(inn);
}

// ---------- export / sdílení ----------
async function doExportPng(mult: number) {
  toast(`Renderuji PNG ${mult}×…`, 8000);
  await new Promise(r => setTimeout(r, 30));
  try {
    const r = await exportPng(renderer, store.get(), assets, mult, now());
    toast(`PNG ${r.W} × ${r.H} px uloženo${r.clamped ? ' (omezeno limitem GPU)' : ''}.`);
  } catch (e) { toast('Export selhal: ' + (e as Error).message, 4000); }
  dirty = true;
}
let recording: { stop: boolean } | null = null;
async function doExportWebm() {
  if (recording) { recording.stop = true; return; }
  if (!('MediaRecorder' in window)) { toast('Prohlížeč neumí nahrávat video.'); return; }
  recording = { stop: false };
  const s = store.get();
  try {
    await exportWebm(renderer, s, assets, p => { $('#toast').textContent = `Nahrávám WebM ${Math.round(p * 100)} % (klik na WebM = zrušit)`; $('#toast').classList.add('on'); }, recording);
    toast(recording.stop ? 'Nahrávání zrušeno.' : 'WebM uloženo.');
  } catch (e) { toast('Video selhalo: ' + (e as Error).message, 4000); }
  recording = null;
}
async function shareUrl(): Promise<{ url: string; reduced: boolean; bytes: number; short: boolean }> {
  const s = store.get();
  const enc = await encode(s, customsOf(s, assets));
  // Odkaz vždy míří na veřejnou verzi na GitHubu, i když appka běží z disku nebo z localhostu.
  const PUBLIC = 'https://sujinka840-rgb.github.io/kytice-z-ruky/';
  const here = location.href.split(/[?#]/)[0];
  const base = location.protocol === 'https:' && !/localhost|127\.0\.0\.1/.test(location.host) ? here : PUBLIC;
  if (shortEnabled()) {
    try {
      const id = await saveShort(enc.code);
      return { url: base + '#s=' + id, reduced: enc.reduced, bytes: enc.bytes, short: true };
    } catch (e) { console.warn('Krátký odkaz selhal, dávám dlouhý', e); }
  }
  const url = base + '#k=' + enc.code;
  return { url, reduced: enc.reduced, bytes: enc.bytes, short: false };
}
async function copyLink() {
  try {
    const { url, reduced, bytes, short } = await shareUrl();
    await navigator.clipboard.writeText(url);
    if (short) { toast('Krátký odkaz zkopírován', 3500); return; }
    toast(`Odkaz zkopírován · ${(bytes / 1024).toFixed(1)} KB${reduced ? ' · tahy zjednodušené, aby se vešly' : ''}`, 3500);
  } catch (e) { toast('Odkaz se nepodařilo zkopírovat: ' + (e as Error).message, 4000); }
}

// ---------- autosave ----------
let saveT = 0;
function autosave() {
  if (mode === 'gift' || KIOSK) return;
  clearTimeout(saveT);
  saveT = window.setTimeout(async () => {
    try {
      const s = store.get();
      const enc = await encode(s, customsOf(s, assets), 400000);
      localStorage.setItem(AUTOSAVE, enc.code);
    } catch { /* plná paměť – nevadí */ }
  }, 900);
}

async function loadEncoded(code: string): Promise<State> {
  const d = await decode(code);
  for (const c of d.customs) await assets.addFromPaths(c.id, c.name, c.w, c.h, c.paths, c.sw);
  return d.state;
}

// ---------- klávesy ----------
document.addEventListener('keydown', e => {
  lastInput = performance.now();
  const tg = e.target as HTMLElement;
  if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (mode === 'gift') return;
  if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); app.upload(); }
  else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); doExportPng(store.get().res); }
  else if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); }
  else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); store.redo(); }
  else if (ctrl) return;
  else if (e.key === ' ') { e.preventDefault(); app.variation(); }
  else if (e.key.toLowerCase() === 'p') play();
  else if (e.key.toLowerCase() === 'h') { document.body.classList.toggle('nopanel'); layout(); }
  else if (e.key.toLowerCase() === 'f') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && app.selected) app.removeFlower(app.selected);
  else if (e.key === 'Escape' && app.selected) app.select(null);
  else if (app.selected && e.key.startsWith('Arrow')) {
    e.preventDefault();
    const k = e.shiftKey ? 0.02 : 0.004;
    store.update(s => {
      const f = s.flowers.find(x => x.uid === app.selected);
      if (!f) return;
      if (e.key === 'ArrowLeft') f.x -= k; if (e.key === 'ArrowRight') f.x += k;
      if (e.key === 'ArrowUp') f.y -= k; if (e.key === 'ArrowDown') f.y += k;
    });
  }
});

// ---------- nahrávání: soubor, drag & drop, schránka ----------
$<HTMLInputElement>('#file').addEventListener('change', e => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) uploadFile(f);
  (e.target as HTMLInputElement).value = '';
});
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (mode !== 'edit') return; e.preventDefault(); dragDepth++; $('#drop').hidden = false; });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f && mode === 'edit') uploadFile(f);
});
window.addEventListener('paste', e => {
  if (mode !== 'edit') return;
  const tg = e.target as HTMLElement;
  if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
  const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  const f = it?.getAsFile();
  if (f) uploadFile(f);
});

// ---------- režimy ----------
function setMode(m: typeof mode) {
  mode = m;
  document.body.classList.toggle('view', m === 'view');
  document.body.classList.toggle('gift', m === 'gift');
  document.body.classList.toggle('kiosk', m === 'kiosk');
  document.body.classList.toggle('nopanel', m !== 'edit');
  $('#modeSw').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.mode === m));
  layout();
  if (m === 'view') play();
}
$('#modeSw').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button');
  if (b?.dataset.mode) setMode(b.dataset.mode as 'edit' | 'view');
});
$('#giftOwn').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  $('#giftUi').hidden = true;
  setMode('edit');
  rebuild();
});
$('#giftReplay').addEventListener('click', () => play());

// ---------- kiosk ----------
let kioskNext = 0, kioskIdx = 0;
function kioskTick() {
  const t = performance.now();
  if (t - lastInput > 60000) {
    // nečinnost: reset a pokračuj ve smyčce presetů
    lastInput = t;
    app.selected = null;
    kioskNext = 0;
  }
  if (t < kioskNext) return;
  const p = PRESETS[kioskIdx % PRESETS.length];
  let s = applyPreset(store.get(), p);
  // každé druhé kolo jiná kytka nebo kytice
  if (kioskIdx % 2 === 0) {
    const r = mulberry(kioskIdx * 77 + 3);
    const n = r() < 0.35 ? 3 : 1;
    const keys = FLOWER_PRESETS.filter(x => !x.hidden).sort(() => r() - 0.5).slice(0, n).map(x => x.key);
    s = { ...s, flowers: keys.map(k => ({ uid: uid(), src: k, x: 0.5, y: 0.47, rot: 0, s: 0.92 })) };
  }
  store.replace(s, false);
  if (s.flowers.length > 1) arrange(false);
  ensureAssets(store.get());
  kioskIdx++;
  play();
  const tl = buildTimeline(store.get(), assets);
  kioskNext = t + Math.max(14000, (tl.total + 6) * 1000);
}

store.subscribe((s, info) => {
  dirty = true;
  if (!info.commit) draftUntil = performance.now() + 220;
  if (info.structural) { ensureAssets(s); rebuild(); }
  document.body.classList.toggle('light', s.theme === 'light');
  if (info.commit) autosave();
  if (s.aspect !== lastAspect) { lastAspect = s.aspect; layout(); }
});
let lastAspect = '';

/** Bez WebGL2 nejde nic vykreslit – místo prázdné stránky návod, co zapnout. */
function showGlHelp(webgl1: boolean) {
  const code = (s: string) => `<code style="font:500 13px var(--mono,monospace);background:#16161a;padding:3px 7px;user-select:all">${s}</code>`;
  const cause = webgl1
    ? 'Prohlížeč běží s grafikou, ale bez WebGL2 – nejspíš je zastaralý.'
    : 'Prohlížeč teď nepoužívá grafickou kartu, takže WebGL vůbec nejde. Nejčastěji je vypnutá hardwarová akcelerace.';
  document.body.innerHTML = `
  <div style="min-height:100vh;display:grid;place-items:center;background:#050506;color:#e9e6df;font:400 15px/1.6 Manrope,sans-serif;padding:40px">
    <div style="max-width:620px">
      <p style="font:700 11px Manrope,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:#a04563;margin:0 0 14px">Kytice z ruky</p>
      <h1 style="font:600 26px/1.25 Manrope,sans-serif;margin:0 0 14px">Potřebuju WebGL2, a ten je teď vypnutý.</h1>
      <p style="margin:0 0 22px;color:#bdb9b0">${cause}</p>
      <ol style="margin:0 0 22px;padding-left:20px;display:grid;gap:12px">
        <li>Do adresního řádku Chromu vlož ${code('chrome://settings/system')} (v Edgi ${code('edge://settings/system')}).</li>
        <li>Zapni <b>Používat grafickou akceleraci, je-li k dispozici</b> a klikni na <b>Znovu spustit</b>.</li>
        <li>Pokud to nepomůže: ${code('chrome://gpu')} – u řádku <i>WebGL2</i> má být „Hardware accelerated“. Když je tam „Disabled“, aktualizuj ovladač grafiky, nebo v ${code('chrome://flags/#ignore-gpu-blocklist')} nastav <b>Enabled</b> a restartuj.</li>
      </ol>
      <p style="margin:0;color:#8d897f;font-size:13px">Přes vzdálenou plochu nebo ve virtuálním počítači WebGL často nejde vůbec – zkus to přímo na počítači.</p>
    </div>
  </div>`;
}

// ---------- start ----------
async function boot() {
  try {
    renderer = new Renderer(glCanvas);
  } catch (e) {
    showGlHelp(!!(e as { webgl1?: boolean }).webgl1);
    return;
  }
  const hash = location.hash;
  let gift = false;
  if (hash.startsWith('#k=') || hash.startsWith('#s=')) {
    try {
      const code = hash.startsWith('#s=') ? await loadShort(hash.slice(3)) : hash.slice(3);
      const s = await loadEncoded(code);
      store.replace(s, false);
      gift = true;
    } catch (e) { toast('Odkaz se nepodařilo přečíst: ' + (e as Error).message, 5000); }
  } else if (!KIOSK) {
    const saved = localStorage.getItem(AUTOSAVE);
    if (saved) {
      try { store.replace(await loadEncoded(saved), false); app.activePreset = null; } catch { /* starý formát */ }
    }
  }
  document.body.classList.toggle('light', store.get().theme === 'light');
  ensureAssets(store.get());
  if (gift) {
    setMode('gift');
    play();
    overlay.addEventListener('click', () => { mouse.amp = 1; });
  } else if (KIOSK) {
    setMode('kiosk');
    document.addEventListener('click', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); }, { once: true });
  } else {
    setMode('edit');
    rebuild();
  }
  layout();
  requestAnimationFrame(loop);
  // vložený odkaz do téže karty (změní se jen hash) → načíst znovu
  window.addEventListener('hashchange', () => { if (/^#[ks]=/.test(location.hash)) location.reload(); });
  document.fonts.ready.then(() => { dirty = true; });
  // pro ladění / screenshoty
  (window as unknown as Record<string, unknown>).__kytice = { store, assets, app, play, applyPreset: app.applyPreset, shareUrl, setMode, uploadFile, renderer,
    presetIds: PRESETS.map(p => p.id),
    styleIds: { line: STYLES.line.map(s => s.id), area: STYLES.area.map(s => s.id), bg: STYLES.bg.map(s => s.id) } };
}
boot();
