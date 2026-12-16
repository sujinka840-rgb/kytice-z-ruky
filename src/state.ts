// Jeden serializovatelný stav: undo/redo, URL hash, autosave.
import { ParamDef, Params, defaults, sanitize } from './schema';
import { STYLES, COMMON, FX } from './layers/registry';
import type { LayerKind, BlendMode } from './layers/types';

export interface FlowerObj {
  uid: string;
  /** id assetu: klíč přednastavené kytky nebo id vlastní kresby */
  src: string;
  x: number; // střed 0..1 šířky
  y: number; // střed 0..1 výšky
  rot: number; // radiány
  s: number; // výška masky vůči výšce plátna
}

export interface LayerState {
  style: string;
  on: boolean;
  opacity: number;
  blend: BlendMode;
  common: Params;
  /** parametry každého stylu zvlášť (přepnutí stylu je nezahodí) */
  p: Record<string, Params>;
}

export interface State {
  v: 1;
  aspect: AspectId;
  res: 1 | 2 | 4;
  flowers: FlowerObj[];
  line: LayerState;
  area: LayerState;
  bg: LayerState;
  fx: Record<string, { on: boolean; p: Params }>;
  anim: Params;
  wish: Params;
  theme: 'dark' | 'light';
}

export type AspectId = '4:5' | '1:1' | '9:16' | '16:9' | 'A4';
export const ASPECTS: { v: AspectId; label: string; w: number; h: number }[] = [
  { v: '4:5', label: '4:5', w: 1080, h: 1350 },
  { v: '1:1', label: '1:1', w: 1080, h: 1080 },
  { v: '9:16', label: '9:16', w: 1080, h: 1920 },
  { v: '16:9', label: '16:9', w: 1920, h: 1080 },
  { v: 'A4', label: 'A4', w: 1240, h: 1754 },
];
export const aspectOf = (a: AspectId) => ASPECTS.find(x => x.v === a) || ASPECTS[0];

export const ANIM_DEFS: ParamDef[] = [
  { key: 'drawDur', label: 'Délka kreslení', type: 'range', min: 1, max: 30, step: 0.5, def: 6, unit: 's', group: 'Kreslení', noVary: true },
  { key: 'pause', label: 'Pauza mezi tahy', type: 'range', min: 0, max: 600, step: 10, def: 60, unit: 'ms', group: 'Kreslení', noVary: true },
  { key: 'bloomDur', label: 'Rozkvět', type: 'range', min: 0, max: 10, step: 0.1, def: 2.4, unit: 's', group: 'Kreslení', noVary: true },
  { key: 'idle', label: 'Dýchání (idle)', type: 'range', min: 0, max: 1, step: 0.01, def: 0.3, pct: true, group: 'Pohyb' },
  { key: 'interact', label: 'Reakce na myš', type: 'range', min: 0, max: 2, step: 0.01, def: 1, pct: true, group: 'Myš' },
  { key: 'mouseMode', label: 'Efekt kurzoru', type: 'choice', options: [{ v: 'ripple', label: 'Vlnění' }, { v: 'pixel', label: 'Rozpixelování' }, { v: 'blur', label: 'Rozmazání' }, { v: 'shatter', label: 'Rozpad' }], def: 'ripple', group: 'Myš' },
  { key: 'mouseR', label: 'Velikost oblasti', type: 'range', min: 40, max: 600, step: 1, def: 200, unit: 'px', group: 'Myš' },
];

export const WISH_FONTS = [
  { v: 'caveat', label: 'Ruka', css: '"Caveat", cursive' },
  { v: 'cormorant', label: 'Serif', css: '"Cormorant Garamond", serif' },
  { v: 'plex', label: 'Strojopis', css: '"IBM Plex Mono", monospace' },
  { v: 'silk', label: 'Pixel', css: '"Silkscreen", monospace' },
  { v: 'manrope', label: 'Grotesk', css: '"Manrope", sans-serif' },
];

export const WISH_DEFS: ParamDef[] = [
  { key: 'on', label: 'Zobrazit přání', type: 'bool', def: true, noVary: true },
  { key: 'text', label: 'Text', type: 'text', def: 'Vše nejlepší', multiline: true, maxLength: 240 },
  { key: 'font', label: 'Font', type: 'choice', options: WISH_FONTS.map(f => ({ v: f.v, label: f.label })), def: 'caveat', noVary: true },
  { key: 'size', label: 'Velikost', type: 'range', min: 14, max: 220, step: 1, def: 76, unit: 'px', noVary: true },
  { key: 'align', label: 'Zarovnání', type: 'choice', options: [{ v: 'left', label: 'Vlevo' }, { v: 'center', label: 'Střed' }, { v: 'right', label: 'Vpravo' }], def: 'center', noVary: true },
  { key: 'color', label: 'Barva', type: 'color', def: '#e9e6df' },
  { key: 'x', label: 'Pozice X', type: 'range', min: 0, max: 1, step: 0.005, def: 0.5, pct: true, noVary: true },
  { key: 'y', label: 'Pozice Y', type: 'range', min: 0, max: 1, step: 0.005, def: 0.9, pct: true, noVary: true },
  { key: 'anim', label: 'Animace', type: 'choice', options: [{ v: 'letters', label: 'Po písmenech' }, { v: 'type', label: 'Psací stroj' }, { v: 'fade', label: 'Fade' }, { v: 'none', label: 'Žádná' }], def: 'letters', noVary: true },
  { key: 'start', label: 'Začátek animace', type: 'range', min: 0, max: 1, step: 0.01, def: 0.35, pct: true, noVary: true },
  { key: 'dur', label: 'Délka animace', type: 'range', min: 0.2, max: 8, step: 0.1, def: 1.6, unit: 's', noVary: true },
  { key: 'fx', label: 'Efekty i na text', type: 'bool', def: false, noVary: true },
  { key: 'sigOn', label: 'Podpis v rohu', type: 'bool', def: true, group: 'Podpis', noVary: true },
  { key: 'sigFrom', label: 'Od', type: 'text', def: '', maxLength: 40, group: 'Podpis' },
  { key: 'sigTo', label: 'Pro', type: 'text', def: '', maxLength: 40, group: 'Podpis' },
  { key: 'sigCorner', label: 'Roh', type: 'choice', options: [{ v: 'bl', label: 'Vlevo dole' }, { v: 'br', label: 'Vpravo dole' }, { v: 'tl', label: 'Vlevo nahoře' }, { v: 'tr', label: 'Vpravo nahoře' }], def: 'bl', group: 'Podpis', noVary: true },
  { key: 'sigSize', label: 'Velikost', type: 'range', min: 8, max: 40, step: 0.5, def: 15, unit: 'px', group: 'Podpis', noVary: true },
  { key: 'sigAutoC', label: 'Barva podle podkladu', type: 'bool', def: true, group: 'Podpis', noVary: true },
  { key: 'sigColor', label: 'Vlastní barva', type: 'color', def: '#e9e6df', group: 'Podpis', noVary: true },
];

function layerDefault(kind: LayerKind, style: string, extra: Partial<LayerState> = {}): LayerState {
  const p: Record<string, Params> = {};
  for (const s of STYLES[kind]) p[s.id] = defaults(s.params);
  return { style, on: true, opacity: 1, blend: 'normal', common: defaults(COMMON[kind]), p, ...extra };
}

export function defaultState(): State {
  const fx: State['fx'] = {};
  for (const f of FX) fx[f.id] = { on: f.id === 'grain', p: defaults(f.params) };
  return {
    v: 1,
    aspect: '4:5',
    res: 2,
    flowers: [{ uid: uid(), src: 'rose', x: 0.5, y: 0.47, rot: 0, s: 0.92 }],
    line: layerDefault('line', 'smooth'),
    area: layerDefault('area', 'dither'),
    bg: layerDefault('bg', 'paper'),
    fx,
    anim: defaults(ANIM_DEFS),
    wish: { ...defaults(WISH_DEFS), on: false },
    theme: 'dark',
  };
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 8);
}

/** Bezpečné načtení (z URL, localStorage): doplní a ořízne vše podle schémat. */
export function normalize(raw: unknown): State {
  const d = defaultState();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<State>;
  const lay = (kind: LayerKind, x: Partial<LayerState> | undefined, base: LayerState): LayerState => {
    const st = STYLES[kind].some(s => s.id === x?.style) ? x!.style! : base.style;
    const p: Record<string, Params> = {};
    for (const s of STYLES[kind]) p[s.id] = sanitize(s.params, x?.p?.[s.id]);
    return {
      style: st,
      on: typeof x?.on === 'boolean' ? x.on : true,
      opacity: typeof x?.opacity === 'number' ? Math.min(1, Math.max(0, x.opacity)) : 1,
      blend: (['normal', 'multiply', 'screen', 'add'] as BlendMode[]).includes(x?.blend as BlendMode) ? x!.blend! : 'normal',
      common: sanitize(COMMON[kind], x?.common),
      p,
    };
  };
  const fx: State['fx'] = {};
  for (const f of FX) fx[f.id] = { on: !!r.fx?.[f.id]?.on, p: sanitize(f.params, r.fx?.[f.id]?.p) };
  const flowers = Array.isArray(r.flowers)
    ? r.flowers.filter(f => f && typeof f.src === 'string').slice(0, 24).map(f => ({
      uid: typeof f.uid === 'string' ? f.uid : uid(),
      src: f.src,
      x: num(f.x, 0.5), y: num(f.y, 0.5), rot: num(f.rot, 0), s: Math.max(0.05, Math.min(3, num(f.s, 0.9))),
    }))
    : d.flowers;
  return {
    v: 1,
    aspect: ASPECTS.some(a => a.v === r.aspect) ? r.aspect! : d.aspect,
    res: r.res === 1 || r.res === 2 || r.res === 4 ? r.res : 2,
    flowers,
    line: lay('line', r.line, d.line),
    area: lay('area', r.area, d.area),
    bg: lay('bg', r.bg, d.bg),
    fx,
    anim: sanitize(ANIM_DEFS, r.anim),
    wish: sanitize(WISH_DEFS, r.wish),
    theme: r.theme === 'light' ? 'light' : 'dark',
  };
}
const num = (v: unknown, def: number) => (typeof v === 'number' && isFinite(v) ? v : def);

// ---------- store ----------
type Listener = (s: State, info: { commit: boolean; structural: boolean }) => void;

export class Store {
  private s: State;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private committed: string;
  private listeners: Listener[] = [];

  constructor(initial: State) {
    this.s = initial;
    this.committed = JSON.stringify(initial);
  }
  get(): State { return this.s; }

  /** Změna stavu. commit=false pro průběžné tažení slideru (do undo až po puštění). */
  update(fn: (s: State) => void, commit = true) {
    fn(this.s);
    if (commit) this.commit();
    this.emit(commit, false);
  }
  replace(s: State, commit = true) {
    this.s = s;
    if (commit) this.commit();
    this.emit(commit, true);
  }
  commit() {
    const j = JSON.stringify(this.s);
    if (j === this.committed) return;
    this.undoStack.push(this.committed);
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack.length = 0;
    this.committed = j;
  }
  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.committed);
    this.committed = prev;
    this.s = JSON.parse(prev);
    this.emit(true, true);
  }
  redo() {
    const nx = this.redoStack.pop();
    if (!nx) return;
    this.undoStack.push(this.committed);
    this.committed = nx;
    this.s = JSON.parse(nx);
    this.emit(true, true);
  }
  subscribe(l: Listener) { this.listeners.push(l); }
  private emit(commit: boolean, structural: boolean) { for (const l of this.listeners) l(this.s, { commit, structural }); }
}
