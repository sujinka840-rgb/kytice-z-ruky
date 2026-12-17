// Hotové kombinace vrstev podle moodboardu.
import { State, defaultState, normalize } from './state';
import type { Params } from './schema';
import type { BlendMode, LayerKind } from './layers/types';
import { FX } from './layers/registry';
import { defaults, vary } from './schema';
import { STYLES, COMMON } from './layers/registry';
import { mulberry } from './layers/line/util';

interface LayerPatch { style: string; opacity?: number; blend?: BlendMode; on?: boolean; common?: Params; p?: Params }
export interface Preset {
  id: string;
  name: string;
  desc: string;
  line: LayerPatch;
  area: LayerPatch;
  bg: LayerPatch;
  fx?: Record<string, Params>;
  wish?: string;
}

export const PRESETS: Preset[] = [
  {
    id: 'tisk', name: 'Tisk', desc: 'halftone modrá na krémové',
    bg: { style: 'paper', common: { c1: '#efe8da', c2: '#c9bfae', grain: 0.25, vignette: 0.15 } },
    area: { style: 'halftone', common: { c1: '#1f3fd1', c2: '#9fb0f0', closing: 18, soft: 2 }, p: { grid: 7, angle: 45, dot: 0.8, grad: 0.85, misreg: 0.35 } },
    line: { style: 'smooth', opacity: 1, blend: 'normal', common: { c1: '#0b1550', thick: 2.4, smooth: 0.6 }, p: { taper: 0.6 } },
    fx: { grain: { amount: 0.18, size: 1.2, anim: false } },
    wish: '#1a2a8a',
  },
  {
    id: 'neon', name: 'Neon', desc: 'glow linka, rozmazaná plocha, černá',
    bg: { style: 'solid', common: { c1: '#050506', grain: 0.1, vignette: 0.4 } },
    area: { style: 'blur', opacity: 1, blend: 'screen', common: { c1: '#ff2d6f', c2: '#ff7a3d', c3: '#7a2cff', closing: 22, expand: 6 }, p: { blur: 26, edge: 0.3, wgrain: 0.25, wobble: 0.6, cmix: 0.8, shift: 6 } },
    line: { style: 'glow', blend: 'screen', common: { c1: '#ff5fa2', c2: '#59d8ff', grad: 1, thick: 2, smooth: 0.7, rough: 0.15 }, p: { glow: 1.8, radius: 14, core: 0.6 } },
    fx: { bloom: { thr: 0.45, intensity: 0.8, radius: 26 }, grain: { amount: 0.22 } },
    wish: '#ffd6e8',
  },
  {
    id: 'onebit', name: '1-bit', desc: 'dither vínová na bílé',
    bg: { style: 'solid', common: { c1: '#f4f1ea', grain: 0, vignette: 0 } },
    area: { style: 'dither', common: { c1: '#5a0e25', c2: '#b8475f', closing: 14, soft: 3 }, p: { algo: 'bayer4', pixel: 3, tones: 2, grad: 0.9, thr: 0.64, noise: 0.25 } },
    line: { style: 'original', common: { c1: '#3a0717', thick: 3.4 }, p: { pencil: 0 } },
    fx: {},
    wish: '#5a0e25',
  },
  {
    id: 'cyan', name: 'Kyanotypie', desc: 'bílá na pruské modři',
    bg: { style: 'cyanotype', common: { c1: '#173c96', c2: '#e8edf4', grain: 0.3, vignette: 0.25 }, p: { expo: 0.55, brush: 0.6 } },
    area: { style: 'blur', opacity: 0.6, blend: 'screen', common: { c1: '#cfe0ff', c2: '#8fb4ff', c3: '#ffffff', closing: 20 }, p: { blur: 16, edge: 0.65, wgrain: 0.55, wobble: 0.3, cmix: 0.5, shift: 0 } },
    line: { style: 'original', common: { c1: '#f5f8ff', thick: 3 }, p: { pencil: 0.35 } },
    fx: { grain: { amount: 0.25, anim: false } },
    wish: '#f5f8ff',
  },
  {
    id: 'pixel', name: 'Pixel', desc: 'pixel bloky + chlupatá linka',
    bg: { style: 'solid', common: { c1: '#08080a', grain: 0.1, vignette: 0.35 } },
    area: { style: 'pixel', opacity: 0.85, common: { c1: '#6d0c1d', c2: '#e3263f', c3: '#ffb3c0', closing: 22, expand: 4 }, p: { block: 30, psoft: 0.8, shift: 0.4, thr: 0.28, grad: 0.7 } },
    line: { style: 'fuzzy', common: { c1: '#d4ffb0', c2: '#5cff8a', grad: 0.8, thick: 2.2 }, p: { flen: 10, density: 1.1, spread: 0.45, wave: 0.4, core: 0.95 } },
    fx: { grain: { amount: 0.2 } },
    wish: '#ffb3c0',
  },
  {
    id: 'akvarel', name: 'Akvarel', desc: 'rozpitá barva + originální linka',
    bg: { style: 'paper', common: { c1: '#f1ede4', c2: '#d4ccbd', grain: 0.2, vignette: 0.1 }, p: { fibers: 0.6, mottle: 0.5 } },
    area: { style: 'blur', opacity: 0.9, blend: 'multiply', common: { c1: '#7d4cff', c2: '#3d6cff', c3: '#c070ff', closing: 20, expand: 6 }, p: { blur: 28, edge: 0.7, wgrain: 0.45, wobble: 0.55, cmix: 0.7, shift: 10 } },
    line: { style: 'original', common: { c1: '#231a3a', thick: 2.6 }, p: { pencil: 0.25 } },
    fx: { grain: { amount: 0.12, anim: false } },
    wish: '#231a3a',
  },
  {
    id: 'terminal', name: 'Terminál', desc: 'ASCII zelená na černé',
    bg: { style: 'solid', common: { c1: '#020403', grain: 0.05, vignette: 0.3 } },
    area: { style: 'ascii', common: { c1: '#1fd65f', c2: '#c8ffd8', closing: 18, expand: 3 }, p: { cell: 12, mode: 'density', chars: ' .:-=+*#%@', font: 'vt', grad: 0.7, cmix: 0.6, flick: 0.25 } },
    line: { style: 'smooth', opacity: 0.85, common: { c1: '#6dff9c', thick: 1.4, smooth: 0.4 }, p: { taper: 0 } },
    fx: { crt: { curve: 0.35, scan: 0.55, mask: 0.3, vig: 0.5 }, bloom: { thr: 0.4, intensity: 0.6, radius: 14 } },
    wish: '#6dff9c',
  },
  {
    id: 'glitch', name: 'Glitch', desc: 'pixel-sort + chromatická aberace',
    bg: { style: 'solid', common: { c1: '#050506', grain: 0.1, vignette: 0.3 } },
    area: { style: 'blur', common: { c1: '#ff7a1a', c2: '#ffd23d', c3: '#8b3dff', closing: 22, expand: 2 }, p: { blur: 12, edge: 0.4, wgrain: 0.2, wobble: 0.4, cmix: 0.9, shift: 0 } },
    line: { style: 'sketch', common: { c1: '#fff1d6', thick: 2.2 }, p: { passes: 3, jitter: 2, alpha: 0.6, over: 8 } },
    fx: { pixelsort: { dir: 'down', thr: 0.38, len: 240, rnd: 0.8 }, chroma: { amount: 6, radial: true }, grain: { amount: 0.25 } },
    wish: '#fff1d6',
  },
  {
    id: 'riso', name: 'Risograf', desc: 'růžový rastr na mřížce křížků',
    bg: { style: 'crossgrid', common: { c1: '#0b0b0d', c2: '#34343a', grain: 0.12, vignette: 0.25 }, p: { spacing: 48, size: 6, lw: 1.2, dots: 0.4 } },
    area: { style: 'halftone', common: { c1: '#ff4fa0', c2: '#5a0e25', closing: 18 }, p: { shape: 'round', grid: 6, angle: 15, dot: 1.1, grad: 0.7, under: 0.25, misreg: 0.3 } },
    line: { style: 'dots', common: { c1: '#ffd1e6', thick: 1.5 }, p: { gap: 4, size: 1.3, rand: 0.3 } },
    fx: { grain: { amount: 0.2 }, bloom: { thr: 0.6, intensity: 0.5, radius: 18 } },
    wish: '#ffd1e6',
  },
  {
    id: 'skica', name: 'Skica', desc: 'tužka na papíře, nic víc',
    bg: { style: 'paper', common: { c1: '#f3efe6', c2: '#cfc7b6', grain: 0.25, vignette: 0.12 }, p: { fibers: 0.7, mottle: 0.4 } },
    area: { style: 'none' },
    line: { style: 'sketch', common: { c1: '#2a2420', c2: '#5a0e25', grad: 0.35, thick: 2.2, rough: 0.2 }, p: { passes: 4, jitter: 2.2, alpha: 0.4, over: 7 } },
    fx: { grain: { amount: 0.1, anim: false } },
    wish: '#2a2420',
  },
  // vlastní vzhledy uživatelky (z jejích sdílených odkazů, 17. 12. 2026)
  {"id":"vinovy-glitch","name":"Vínový glitch","desc":"dither + pixel-sort, vínová na papíře","bg":{"style":"paper","opacity":1,"blend":"normal","on":true,"common":{"c1":"#f4f1ea","c2":"#2a2a2e","grain":0,"vignette":0,"seed":11,"lblur":0,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"fibers":0.31,"mottle":1}},"area":{"style":"dither","opacity":1,"blend":"normal","on":true,"common":{"closing":14,"expand":0,"soft":3,"c1":"#a1596e","c2":"#39ff88","c3":"#f2b8a0","seed":3,"lblur":0,"stemOn":false,"stemC":"#4f8a3c","stemMix":1,"stemThr":0.42,"stemShow":false,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"algo":"atkinson","pixel":8,"tones":2,"thr":0.64,"grad":0.9,"noise":0.25}},"line":{"style":"original","opacity":0.69,"blend":"multiply","on":true,"common":{"thick":0.5,"smooth":0,"rough":0.74,"c1":"#910330","c2":"#ffffff","grad":0.29,"seed":7,"lblur":0,"stemOn":false,"stemC":"#4f8a3c","stemMix":0.61,"stemThr":0.1,"stemShow":false,"fnOn":true,"fnAmt":11,"fnScale":40,"fnOct":4,"fnWarp":0.3,"fnSpeed":1.24},"p":{"pencil":0}},"fx":{"pixelsort":{"dir":"down","thr":0.28,"len":139,"rnd":0.49},"chroma":{"amount":15.3,"radial":true}},"wish":"#601028"},
  {"id":"zhava-mriz","name":"Žhavá mřížka","desc":"neon, rozpitá plocha, CRT na mřížce","bg":{"style":"crossgrid","opacity":1,"blend":"normal","on":true,"common":{"c1":"#050506","c2":"#2a2a2e","grain":0.73,"vignette":0.95,"seed":4087,"lblur":400,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"spacing":155,"size":16,"lw":3.5,"dots":1}},"area":{"style":"blur","opacity":1,"blend":"screen","on":true,"common":{"closing":60,"expand":28.5,"soft":39,"c1":"#ff2d6f","c2":"#090401","c3":"#7a2cff","seed":4211,"lblur":0,"stemOn":true,"stemC":"#47c21e","stemMix":0.65,"stemThr":0.73,"stemShow":false,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"blur":71.5,"edge":0.78,"wgrain":0.25,"wobble":0.56,"cmix":0.88,"shift":1.5}},"line":{"style":"glow","opacity":0.45,"blend":"normal","on":true,"common":{"thick":6.9,"smooth":0.63,"rough":0,"c1":"#fe62a3","c2":"#fff700","grad":0.39,"seed":600,"lblur":0,"stemOn":false,"stemC":"#40ff00","stemMix":0.14,"stemThr":0.35,"stemShow":false,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"glow":1.05,"radius":6,"core":0.32,"flicker":0.2}},"fx":{"pixelsort":{"dir":"left","thr":0.19,"len":387,"rnd":0.9},"chroma":{"amount":15.7,"radial":true},"bloom":{"thr":0.26,"intensity":0.8,"radius":31.5},"crt":{"curve":0.48,"scan":0.55,"mask":0.56,"vig":0.29}},"wish":"#ffac4d"},
  {"id":"cerveny-zavoj","name":"Červený závoj","desc":"rozpitá červená pod modrou linkou","bg":{"style":"paper","opacity":1,"blend":"normal","on":true,"common":{"c1":"#efe8da","c2":"#c9bfae","grain":0.25,"vignette":0.15,"seed":11,"lblur":0,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"fibers":0.5,"mottle":0.4}},"area":{"style":"blur","opacity":1,"blend":"normal","on":true,"common":{"closing":5,"expand":25.5,"soft":34.5,"c1":"#ff0000","c2":"#9fb0f0","c3":"#f2b8a0","seed":3,"lblur":0,"stemOn":true,"stemC":"#4f8a3c","stemMix":0.66,"stemThr":0.19,"stemShow":false,"fnOn":true,"fnAmt":43,"fnScale":139,"fnOct":3,"fnWarp":0,"fnSpeed":0.4},"p":{"blur":26,"edge":0.55,"wgrain":0.4,"wobble":0.5,"cmix":0.65,"shift":8}},"line":{"style":"smooth","opacity":1,"blend":"normal","on":true,"common":{"thick":2.4,"smooth":0.6,"rough":0,"c1":"#0b1550","c2":"#ffffff","grad":0,"seed":7,"lblur":0,"stemOn":true,"stemC":"#4f8a3c","stemMix":1,"stemThr":0.34,"stemShow":false,"fnOn":false,"fnAmt":24,"fnScale":240,"fnOct":4,"fnWarp":0.3,"fnSpeed":0.4},"p":{"taper":0.6}},"fx":{"grain":{"amount":0.18,"size":1.2,"anim":false}},"wish":"#1a2a8a"},
];

/** použij preset: vrstvy a efekty se nastaví, kytky a text přání zůstanou */
export function applyPreset(s: State, pr: Preset): State {
  const d = defaultState();
  const o: State = JSON.parse(JSON.stringify(s));
  for (const kind of ['line', 'area', 'bg'] as LayerKind[]) {
    const patch = pr[kind];
    const base = d[kind];
    const L = { ...base, p: { ...base.p } };
    L.style = patch.style;
    L.opacity = patch.opacity ?? 1;
    L.blend = patch.blend ?? 'normal';
    L.on = patch.on ?? true;
    L.common = { ...defaults(COMMON[kind]), ...(patch.common || {}) };
    const st = STYLES[kind].find(x => x.id === patch.style);
    if (st) L.p[st.id] = { ...defaults(st.params), ...(patch.p || {}) };
    o[kind] = L;
  }
  for (const f of FX) o.fx[f.id] = { on: !!pr.fx?.[f.id], p: { ...defaults(f.params), ...(pr.fx?.[f.id] || {}) } };
  if (pr.wish) o.wish.color = pr.wish;
  return o;
}

/** Nová variace: seedy přehozené, parametry lehce posunuté. */
export function variation(s: State, which: LayerKind[] = ['line', 'area', 'bg'], amount = 0.12): State {
  const o: State = JSON.parse(JSON.stringify(s));
  const r = mulberry((Math.random() * 1e9) | 0);
  for (const kind of which) {
    const L = o[kind];
    const st = STYLES[kind].find(x => x.id === L.style);
    if (!st) continue;
    L.p[st.id] = vary(st.params, L.p[st.id], r, amount);
    // společné: jen seed a tvarové parametry, barvy nechat
    L.common = vary(COMMON[kind], L.common, r, amount * 0.6);
  }
  for (const f of FX) if (o.fx[f.id].on) o.fx[f.id].p = vary(f.params, o.fx[f.id].p, r, amount * 0.7);
  return o;
}

// ---------- vlastní presety (uložené v prohlížeči) ----------
export interface UserPreset {
  id: string;
  name: string;
  created: number;
  look: Pick<State, 'line' | 'area' | 'bg' | 'fx'> & { wishColor?: string };
}
const USER_KEY = 'kytice-user-presets';

export function loadUserPresets(): UserPreset[] {
  try {
    const a = JSON.parse(localStorage.getItem(USER_KEY) || '[]');
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}
function storeUserPresets(list: UserPreset[]) { localStorage.setItem(USER_KEY, JSON.stringify(list)); }

/** uloží aktuální vzhled (vrstvy, efekty, barvu přání) pod jménem; stejné jméno přepíše */
export function saveUserPreset(s: State, name: string): UserPreset {
  const list = loadUserPresets();
  const look = JSON.parse(JSON.stringify({ line: s.line, area: s.area, bg: s.bg, fx: s.fx, wishColor: s.wish.color }));
  const old = list.find(p => p.name.toLowerCase() === name.toLowerCase());
  const p: UserPreset = { id: old?.id || 'u:' + Date.now().toString(36), name, created: Date.now(), look };
  storeUserPresets(old ? list.map(x => (x.id === old.id ? p : x)) : [...list, p]);
  return p;
}
export function deleteUserPreset(id: string) { storeUserPresets(loadUserPresets().filter(p => p.id !== id)); }

/** použij vlastní preset: jako applyPreset – kytky a text přání zůstanou */
export function applyUserPreset(s: State, p: UserPreset): State {
  const d = defaultState();
  const o: State = JSON.parse(JSON.stringify(s));
  for (const kind of ['line', 'area', 'bg'] as LayerKind[]) {
    const L = JSON.parse(JSON.stringify(p.look[kind]));
    o[kind] = { ...d[kind], ...L, p: { ...d[kind].p, ...(L.p || {}) }, common: { ...d[kind].common, ...(L.common || {}) } };
  }
  for (const f of FX) {
    const v = p.look.fx?.[f.id];
    o.fx[f.id] = { on: !!v?.on, p: { ...defaults(f.params), ...(v?.p || {}) } };
  }
  if (p.look.wishColor) o.wish.color = p.look.wishColor;
  return normalize(o);
}
