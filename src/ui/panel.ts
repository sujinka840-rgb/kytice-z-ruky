// Pravý panel – generovaný ze schémat parametrů.
import { h, chips, slider, paramGroups, paramRow } from './controls';
import type { State, Store } from '../state';
import { ANIM_DEFS, WISH_DEFS, ASPECTS } from '../state';
import { PRESETS as FLOWER_PRESETS, presetUrl, Assets, Asset } from '../assets';
import { STYLES, COMMON, FX, LAYER_LABEL } from '../layers/registry';
import { BLENDS, LayerKind } from '../layers/types';
import { PRESETS, loadUserPresets } from '../presets';
import type { ExtractOpts } from '../extract/types';
import type { RangeDef } from '../schema';

export interface AppApi {
  store: Store;
  assets: Assets;
  selected: string | null;
  bouquet: boolean;
  activePreset: string | null;
  closed: Set<string>;
  select(uid: string | null): void;
  toast(msg: string): void;
  pickFlower(key: string): void;
  removeFlower(uid: string): void;
  moveFlower(uid: string, dir: number): void;
  duplicateFlower(uid: string): void;
  arrange(): void;
  upload(): void;
  reextract(id: string, opts: ExtractOpts): void;
  play(): void;
  variation(): void;
  randomLayer(kind: LayerKind): void;
  applyPreset(id: string): void;
  saveUserPreset(): void;
  deleteUserPreset(id: string): void;
  exportPng(mult: number): void;
  exportWebm(): void;
  copyLink(): void;
  copyImage(): void;
  setBouquet(on: boolean): void;
  reset(): void;
  rebuild(): void;
}

function section(app: AppApi, id: string, title: string, right: HTMLElement | string | null, body: HTMLElement): HTMLElement {
  const sec = h('section', { class: 'sec' + (app.closed.has(id) ? ' closed' : ''), 'data-id': id });
  const r = h('span', { class: 'r' });
  if (right) r.append(right);
  r.append(h('i', { class: 'tw' }));
  const head = h('h3', { tabindex: '0', role: 'button', 'aria-expanded': String(!app.closed.has(id)) }, h('span', {}, title), r);
  const toggle = () => {
    sec.classList.toggle('closed');
    if (sec.classList.contains('closed')) app.closed.add(id); else app.closed.delete(id);
    head.setAttribute('aria-expanded', String(!sec.classList.contains('closed')));
  };
  head.addEventListener('click', e => { if ((e.target as HTMLElement).closest('.r button')) return; toggle(); });
  head.addEventListener('keydown', e => { if (e.key === 'Enter') toggle(); });
  sec.append(head, h('div', { class: 'body' }, body));
  return sec;
}

function btns(list: [string, () => void, boolean?][]): HTMLElement {
  const b = h('div', { class: 'btns' });
  for (const [label, fn, dis] of list) {
    const x = h('button', { type: 'button' }, label) as HTMLButtonElement;
    if (dis) x.disabled = true;
    x.addEventListener('click', fn);
    b.append(x);
  }
  return b;
}

export function buildPanel(root: HTMLElement, app: AppApi) {
  const st = app.store.get();
  const scroll = root.scrollTop;
  root.innerHTML = '';
  const upd = (fn: (s: State) => void, commit: boolean) => app.store.update(fn, commit);

  // hlavička panelu
  const theme = chips([{ v: 'dark', label: 'Tmavý' }, { v: 'light', label: 'Světlý' }], st.theme, v => upd(s => { s.theme = v as 'dark' | 'light'; }, true));
  root.append(h('div', { class: 'ptop' }, h('span', { class: 'k' }, 'Panel'), theme));

  // ---------- KYTKY ----------
  {
    const body = h('div');
    body.append(h('div', { class: 'row' }, h('label', {}, 'Výběr'), chips([{ v: 'one', label: 'Jedna' }, { v: 'many', label: 'Kytice' }], app.bouquet ? 'many' : 'one', v => app.setBouquet(v === 'many'))));
    const tiles = h('div', { class: 'tiles' });
    const count = (id: string) => st.flowers.filter(f => f.src === id).length;
    const tile = (id: string, name: string, img: HTMLElement) => {
      const n = count(id);
      const t = h('button', { type: 'button', class: 'tile' + (n ? ' on' : ''), title: name }, img, h('span', {}, name), n > 1 ? h('i', { class: 'n' }, '×' + n) : null);
      t.addEventListener('click', () => app.pickFlower(id));
      tiles.append(t);
    };
    for (const p of FLOWER_PRESETS.filter(x => !x.hidden)) tile(p.key, p.name, h('img', { src: presetUrl(p.key), alt: '', loading: 'lazy' }));
    for (const a of app.assets.all().filter(x => x.kind === 'custom')) {
      const c = app.assets.maskCanvas(a);
      const img = h('img', { src: c.toDataURL(), alt: '' });
      img.style.filter = st.theme === 'light' ? 'invert(1)' : 'none';
      tile(a.id, a.name, img);
    }
    const add = h('button', { type: 'button', class: 'tile add', title: 'Nahrát kresbu nebo fotku (Ctrl+O)' }, h('span', {}, '+ Nahrát\nkresbu\nči fotku'));
    add.addEventListener('click', () => app.upload());
    tiles.append(add);
    body.append(tiles);
    body.append(h('div', { class: 'note' }, 'Přetáhni obrázek na plátno, vlož ze schránky (Ctrl+V) nebo Ctrl+O. Kresba i fotka skutečné kytky.'));

    // kompozice
    const objs = h('div', { class: 'objs' });
    st.flowers.forEach((f, i) => {
      const a = app.assets.get(f.src);
      const name = a?.name || FLOWER_PRESETS.find(p => p.key === f.src)?.name || f.src;
      const ops = h('span', { class: 'ops' });
      const mk = (t: string, title: string, fn: () => void) => { const b = h('button', { type: 'button', title }, t); b.addEventListener('click', e => { e.stopPropagation(); fn(); }); ops.append(b); };
      mk('↑', 'Dopředu', () => app.moveFlower(f.uid, 1));
      mk('↓', 'Dozadu', () => app.moveFlower(f.uid, -1));
      mk('⧉', 'Duplikovat', () => app.duplicateFlower(f.uid));
      mk('×', 'Smazat', () => app.removeFlower(f.uid));
      const row = h('div', { class: 'obj' + (app.selected === f.uid ? ' on' : '') }, h('span', { class: 'nm' }, `${String(i + 1).padStart(2, '0')} ${name}`), ops);
      row.addEventListener('click', () => app.select(app.selected === f.uid ? null : f.uid));
      objs.append(row);
    });
    body.append(objs);
    const sel = st.flowers.find(f => f.uid === app.selected);
    if (sel) {
      const set = (k: 'x' | 'y' | 'rot' | 's') => (v: number | string | boolean, c: boolean) => upd(s => { const o = s.flowers.find(x => x.uid === sel.uid); if (o) o[k] = v as number; }, c);
      const defs: [RangeDef, 'x' | 'y' | 'rot' | 's', number][] = [
        [{ key: 'x', label: 'Pozice X', type: 'range', min: -0.2, max: 1.2, step: 0.001, def: 0.5, pct: true }, 'x', sel.x],
        [{ key: 'y', label: 'Pozice Y', type: 'range', min: -0.2, max: 1.2, step: 0.001, def: 0.5, pct: true }, 'y', sel.y],
        [{ key: 'rot', label: 'Otočení', type: 'range', min: -3.1416, max: 3.1416, step: 0.01, def: 0 }, 'rot', sel.rot],
        [{ key: 's', label: 'Měřítko', type: 'range', min: 0.1, max: 2.5, step: 0.01, def: 0.9, pct: true }, 's', sel.s],
      ];
      const g = h('div', { class: 'grp' }, h('div', { class: 'gl' }, 'Vybraná kytka'));
      for (const [d, k, v] of defs) g.append(h('div', { class: 'row' }, h('label', {}, d.label), slider(d, v, set(k))));
      body.append(g);
    }
    body.append(btns([['Uspořádat do kytice', () => app.arrange(), st.flowers.length < 2], ['Vše od začátku', () => app.reset()]]));
    root.append(section(app, 'flowers', 'Kytky', String(st.flowers.length).padStart(2, '0'), body));
  }

  // ---------- EXTRAKCE ----------
  {
    const sel = st.flowers.find(f => f.uid === app.selected) || st.flowers[st.flowers.length - 1];
    const a = sel ? app.assets.get(sel.src) : undefined;
    root.append(section(app, 'extract', 'Extrakce', a ? (a.kind === 'custom' ? (a.mode === 'photo' ? 'fotka' : 'kresba') : 'preset') : '', extractBody(app, a)));
  }

  // ---------- PRESETY ----------
  {
    const grid = h('div', { class: 'presets' });
    for (const p of PRESETS) {
      const b = h('button', { type: 'button', class: app.activePreset === p.id ? 'on' : '' }, p.name, h('small', {}, p.desc));
      b.addEventListener('click', () => app.applyPreset(p.id));
      grid.append(b);
    }
    const mine = loadUserPresets();
    const body = h('div', {}, grid);
    if (mine.length) {
      const ug = h('div', { class: 'presets mine' });
      for (const p of mine) {
        const b = h('button', { type: 'button', class: app.activePreset === p.id ? 'on' : '', title: p.name }, p.name, h('small', {}, new Date(p.created).toLocaleDateString('cs-CZ')));
        b.addEventListener('click', () => app.applyPreset(p.id));
        const x = h('span', { class: 'del', title: 'Smazat preset', role: 'button' }, '×');
        x.addEventListener('click', e => { e.stopPropagation(); app.deleteUserPreset(p.id); });
        b.append(x);
        ug.append(b);
      }
      body.append(h('p', { class: 'mine-h' }, 'Moje presety'), ug);
    }
    body.append(btns([['Nová variace · Space', () => app.variation()], ['Uložit jako preset', () => app.saveUserPreset()]]));
    root.append(section(app, 'presets', 'Presety', String(PRESETS.length + mine.length), body));
  }

  // ---------- VRSTVY ----------
  for (const kind of ['line', 'area', 'bg'] as LayerKind[]) root.append(layerSection(app, kind));

  // ---------- EFEKTY ----------
  {
    const body = h('div');
    for (const fx of FX) {
      const fs = st.fx[fx.id];
      const g = h('div', { class: 'grp' });
      g.append(h('div', { class: 'row' }, h('label', {}, fx.label), chips([{ v: '1', label: 'Zap' }, { v: '0', label: 'Vyp' }], fs.on ? '1' : '0', v => { upd(s => { s.fx[fx.id].on = v === '1'; }, true); app.rebuild(); })));
      if (fs.on) for (const d of fx.params) g.append(paramRow(d, fs.p, (v, c) => upd(s => { s.fx[fx.id].p[d.key] = v; }, c)));
      body.append(g);
    }
    const n = FX.filter(f => st.fx[f.id].on).length;
    root.append(section(app, 'fx', 'Efekty', n ? n + ' zap' : 'vyp', body));
  }

  // ---------- ANIMACE ----------
  {
    const body = h('div');
    body.append(paramGroups(ANIM_DEFS, st.anim, (k, v, c) => upd(s => { s.anim[k] = v; }, c)));
    body.append(btns([['Přehrát · P', () => app.play()]]));
    body.append(h('div', { class: 'note' }, 'Kreslení jde po tazích v pořadí, jak je ruka nakreslila (od nejdelšího, navazují nejbližší konce). Klik nebo pohyb myší v náhledu rozvlní body a dither.'));
    root.append(section(app, 'anim', 'Animace', null, body));
  }

  // ---------- PŘÁNÍ ----------
  {
    const body = paramGroups(WISH_DEFS, st.wish, (k, v, c) => upd(s => { s.wish[k] = v; }, c));
    body.append(h('div', { class: 'note' }, 'Text jde v náhledu chytit a posunout. Fonty s diakritikou běží offline.'));
    root.append(section(app, 'wish', 'Přání', st.wish.on ? 'zap' : 'vyp', body));
  }

  // ---------- EXPORT ----------
  {
    const body = h('div');
    body.append(h('div', { class: 'row' }, h('label', {}, 'Poměr stran'), chips(ASPECTS.map(a => ({ v: a.v, label: a.label })), st.aspect, v => upd(s => { s.aspect = v as State['aspect']; }, true))));
    body.append(h('div', { class: 'row' }, h('label', {}, 'PNG'), btns([['1×', () => app.exportPng(1)], ['2×', () => app.exportPng(2)], ['4× tisk', () => app.exportPng(4)]])));
    body.append(h('div', { class: 'row' }, h('label', {}, 'Video'), btns([['WebM animace', () => app.exportWebm()]])));
    body.append(h('div', { class: 'row' }, h('label', {}, 'Sdílet'), btns([['Kopírovat odkaz', () => app.copyLink()], ['Obrázek', () => app.copyImage()]])));
    body.append(h('div', { class: 'note' }, 'Odkaz nese celý stav i tahy kresby (bez serveru). Kdo ho otevře, uvidí, jak se kytice nakreslí, rozkvete a objeví se přání.'));
    body.append(h('div', { class: 'kbd' },
      ...([['Space', 'nová variace'], ['P', 'přehrát'], ['Ctrl+O', 'nahrát'], ['Ctrl+S', 'export PNG'], ['Ctrl+Z/Y', 'zpět / znovu'], ['H', 'skrýt panel'], ['F', 'fullscreen'], ['Del', 'smazat kytku']] as [string, string][])
        .map(([k, v]) => h('div', {}, h('b', {}, k), v))));
    root.append(section(app, 'export', 'Export / Sdílet', null, body));
  }
  root.scrollTop = scroll;
}

function layerSection(app: AppApi, kind: LayerKind): HTMLElement {
  const st = app.store.get();
  const L = st[kind];
  const upd = (fn: (s: State) => void, commit: boolean) => app.store.update(fn, commit);
  const body = h('div');
  const styles = STYLES[kind];
  body.append(h('div', { class: 'row full' }, h('label', {}, 'Styl'), chips(styles.map(s => ({ v: s.id, label: s.label })), L.style, v => { upd(s => { s[kind].style = v; }, true); app.rebuild(); })));
  if (kind !== 'bg') {
    body.append(h('div', { class: 'row' }, h('label', {}, 'Krytí'), slider({ key: 'opacity', label: 'Krytí', type: 'range', min: 0, max: 1, step: 0.01, def: 1, pct: true }, L.opacity, (v, c) => upd(s => { s[kind].opacity = v as number; }, c))));
    body.append(h('div', { class: 'row' }, h('label', {}, 'Prolnutí'), chips(BLENDS, L.blend, v => upd(s => { s[kind].blend = v as typeof L.blend; }, true))));
  }
  const style = styles.find(s => s.id === L.style)!;
  if (style.params.length) body.append(paramGroups(style.params, L.p[style.id], (k, v, c) => upd(s => { s[kind].p[style.id][k] = v; }, c)));
  if (style.id !== 'none') body.append(paramGroups(COMMON[kind], L.common, (k, v, c) => upd(s => { s[kind].common[k] = v; }, c)));
  body.append(btns([['Náhodně', () => app.randomLayer(kind)]]));
  const vis = h('button', { type: 'button', class: 'vis' + (L.on ? '' : ' off'), title: 'Viditelnost vrstvy' }, L.on ? 'ON' : 'OFF');
  vis.addEventListener('click', e => { e.stopPropagation(); upd(s => { s[kind].on = !s[kind].on; }, true); app.rebuild(); });
  const wrap = h('span', {}, h('span', {}, style.label + ' '), vis);
  wrap.style.display = 'flex'; wrap.style.gap = '8px'; wrap.style.alignItems = 'center';
  return section(app, kind, LAYER_LABEL[kind], wrap, body);
}

// ---------- extrakce ----------
function extractBody(app: AppApi, a: Asset | undefined): HTMLElement {
  const body = h('div');
  if (!a) { body.append(h('div', { class: 'note' }, 'Žádná kytka.')); return body; }
  if (a.kind === 'preset' || !a.source) {
    body.append(h('div', { class: 'note' }, a.kind === 'preset'
      ? `Přednastavená skica „${a.name}“ – vyčištěná maska. ${a.paths.length} tahů.`
      : `Kresba z odkazu – ${a.paths.length} tahů (zdrojový obrázek není k dispozici).`));
    if (a.kind === 'preset') body.append(previewCanvas(app, a, null));
    return body;
  }
  const o: ExtractOpts = { ...a.source.opts };
  const run = (patch: Partial<ExtractOpts>) => { Object.assign(o, patch); app.reextract(a.id, { ...o }); };
  body.append(h('div', { class: 'row' }, h('label', {}, 'Režim'), chips([{ v: 'auto', label: 'Auto' }, { v: 'drawing', label: 'Kresba' }, { v: 'photo', label: 'Fotka' }], o.mode, v => run({ mode: v as ExtractOpts['mode'] }))));
  const isPhoto = o.mode === 'photo' || (o.mode === 'auto' && a.mode === 'photo');
  const rng = (key: string, label: string, min: number, max: number, step: number, def: number, val: number, pct = false) =>
    h('div', { class: 'row' }, h('label', {}, label), slider({ key, label, type: 'range', min, max, step, def, pct }, val, (v, c) => { if (c) run({ [key]: v } as Partial<ExtractOpts>); }));
  if (!isPhoto) {
    body.append(rng('threshold', 'Práh', 150, 235, 1, 185, o.threshold));
    body.append(rng('minDot', 'Odstranit tečky', 0, 600, 5, 90, o.minDot));
    body.append(h('div', { class: 'row' }, h('label', {}, 'Ignorovat okraje'), chips([{ v: '1', label: 'Zap' }, { v: '0', label: 'Vyp' }], o.ignoreEdges ? '1' : '0', v => run({ ignoreEdges: v === '1' }))));
  } else {
    body.append(rng('maskSens', 'Citlivost masky', 0, 1, 0.01, 0.5, o.maskSens, true));
    body.append(rng('edgeSens', 'Citlivost hran', 0, 1, 0.01, 0.5, o.edgeSens, true));
  }
  body.append(previewCanvas(app, a, o));
  body.append(h('div', { class: 'note' }, `${a.mode === 'photo' ? 'Fotka' : 'Kresba'} · ${a.paths.length} tahů · ${a.w}×${a.h} px · ${Math.round(a.ms)} ms`));
  return body;
}

let tool: 'crop' | 'erase' = 'erase';
let eraseR = 0.012;

function previewCanvas(app: AppApi, a: Asset, o: ExtractOpts | null): HTMLElement {
  const wrap = h('div');
  const cv = h('canvas') as HTMLCanvasElement;
  const box = h('div', { class: 'xprev' }, cv);
  const src = a.source?.bitmap;
  const SW = src ? src.width : a.w, SH = src ? src.height : a.h;
  const W = 600;
  cv.width = W; cv.height = Math.round((W * SH) / SW);
  const c = cv.getContext('2d')!;
  const mask = app.assets.maskCanvas(a);
  const tinted = document.createElement('canvas');
  tinted.width = mask.width; tinted.height = mask.height;
  const tc = tinted.getContext('2d')!;
  tc.drawImage(mask, 0, 0);
  tc.globalCompositeOperation = 'source-in';
  tc.fillStyle = '#5a0e25';
  tc.fillRect(0, 0, tinted.width, tinted.height);
  let drag: [number, number, number, number] | null = null;
  const paint = () => {
    c.fillStyle = '#f2efe8';
    c.fillRect(0, 0, cv.width, cv.height);
    if (src) {
      c.globalAlpha = 0.3;
      c.drawImage(src, 0, 0, cv.width, cv.height);
      c.globalAlpha = 1;
      const [x0, y0, x1, y1] = a.srcRect;
      c.drawImage(tinted, x0 * cv.width, y0 * cv.height, (x1 - x0) * cv.width, (y1 - y0) * cv.height);
    } else c.drawImage(tinted, 0, 0, cv.width, cv.height);
    const cr = drag || o?.crop;
    if (cr) {
      c.strokeStyle = '#050506';
      c.setLineDash([4, 3]);
      c.strokeRect(Math.min(cr[0], cr[2]) * cv.width, Math.min(cr[1], cr[3]) * cv.height, Math.abs(cr[2] - cr[0]) * cv.width, Math.abs(cr[3] - cr[1]) * cv.height);
      c.setLineDash([]);
    }
    if (o?.erase?.length) {
      c.fillStyle = 'rgba(255,80,80,.25)';
      const L = Math.max(cv.width, cv.height);
      for (let i = 0; i + 2 < o.erase.length; i += 3) { c.beginPath(); c.arc(o.erase[i] * cv.width, o.erase[i + 1] * cv.height, o.erase[i + 2] * L, 0, 7); c.fill(); }
    }
  };
  paint();
  wrap.append(box);
  if (!o) return wrap;
  const pos = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId);
    const p0 = pos(e);
    if (tool === 'crop') drag = [p0[0], p0[1], p0[0], p0[1]];
    else { o.erase = [...(o.erase || []), p0[0], p0[1], eraseR]; paint(); }
    const mv = (ev: PointerEvent) => {
      const p = pos(ev);
      if (tool === 'crop' && drag) { drag[2] = p[0]; drag[3] = p[1]; }
      else o.erase!.push(p[0], p[1], eraseR);
      paint();
    };
    const up = () => {
      cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up);
      if (tool === 'crop' && drag) {
        if (Math.abs(drag[2] - drag[0]) > 0.02 && Math.abs(drag[3] - drag[1]) > 0.02) o.crop = [Math.min(drag[0], drag[2]), Math.min(drag[1], drag[3]), Math.max(drag[0], drag[2]), Math.max(drag[1], drag[3])];
        drag = null;
      }
      app.reextract(a.id, { ...o });
    };
    cv.addEventListener('pointermove', mv);
    cv.addEventListener('pointerup', up);
  });
  wrap.append(h('div', { class: 'row' }, h('label', {}, 'Nástroj'), chips([{ v: 'erase', label: 'Guma' }, { v: 'crop', label: 'Ořez' }], tool, v => { tool = v as 'crop' | 'erase'; })));
  wrap.append(h('div', { class: 'row' }, h('label', {}, 'Velikost gumy'), slider({ key: 'er', label: 'Guma', type: 'range', min: 0.003, max: 0.06, step: 0.001, def: 0.012, pct: true }, eraseR, v => { eraseR = v as number; })));
  wrap.append(btns([
    ['Zrušit ořez', () => { o.crop = null; app.reextract(a.id, { ...o }); }, !o.crop],
    ['Vrátit gumu', () => { o.erase = []; app.reextract(a.id, { ...o }); }, !o.erase?.length],
  ]));
  return wrap;
}
