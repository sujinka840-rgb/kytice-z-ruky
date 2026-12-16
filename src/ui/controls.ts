// Vlastní ovládací prvky: slider (linka + hodnota, tažení po čísle, šipky, dvojklik = reset), chipy, barva, text.
import type { ParamDef, RangeDef, Params } from '../schema';

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string | null | undefined)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
}

export function fmt(d: RangeDef, v: number): string {
  if (d.pct) return Math.round(v * 100) + '%';
  const dec = d.step >= 1 ? 0 : d.step >= 0.1 ? 1 : 2;
  const u = d.unit === 'px' ? '' : d.unit || '';
  return v.toFixed(dec) + u;
}

export type Setter = (v: number | string | boolean, commit: boolean) => void;

export function slider(d: RangeDef, value: number, set: Setter): HTMLElement {
  let v = value;
  const fill = h('div', { class: 'fill' });
  const knob = h('div', { class: 'knob' });
  const track = h('div', { class: 'track' }, fill, knob);
  const val = h('input', { class: 'val', type: 'text', spellcheck: 'false', 'aria-label': d.label }) as HTMLInputElement;
  const el = h('div', { class: 'sl', title: d.label + ' · dvojklik = výchozí' }, track, val);
  const clamp = (x: number) => {
    x = Math.round(x / d.step) * d.step;
    return +Math.min(d.max, Math.max(d.min, x)).toFixed(5);
  };
  const paint = () => {
    const t = (v - d.min) / (d.max - d.min);
    fill.style.width = t * 100 + '%';
    knob.style.left = t * 100 + '%';
    if (document.activeElement !== val) val.value = fmt(d, v);
  };
  const apply = (x: number, commit: boolean) => {
    const n = clamp(x);
    if (n !== v || commit) { v = n; paint(); set(v, commit); }
  };
  paint();
  // tažení po lince
  track.addEventListener('pointerdown', e => {
    track.setPointerCapture(e.pointerId);
    const r = track.getBoundingClientRect();
    const at = (cx: number) => d.min + Math.min(1, Math.max(0, (cx - r.left) / r.width)) * (d.max - d.min);
    apply(at(e.clientX), false);
    const mv = (ev: PointerEvent) => apply(at(ev.clientX), false);
    const up = () => { track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', up); apply(v, true); };
    track.addEventListener('pointermove', mv);
    track.addEventListener('pointerup', up);
  });
  // tažení přímo na čísle (vodorovně i svisle)
  val.addEventListener('pointerdown', e => {
    if (document.activeElement === val) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, v0 = v;
    let moved = false;
    val.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => {
      const dx = ev.clientX - x0 - (ev.clientY - y0);
      if (Math.abs(dx) > 2) moved = true;
      const k = (d.max - d.min) / (ev.shiftKey ? 800 : 200);
      apply(v0 + dx * k, false);
    };
    const up = () => {
      val.removeEventListener('pointermove', mv); val.removeEventListener('pointerup', up);
      if (moved) apply(v, true); else { val.focus(); val.select(); }
    };
    val.addEventListener('pointermove', mv);
    val.addEventListener('pointerup', up);
  });
  val.addEventListener('keydown', e => {
    const k = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); apply(v + d.step * k, true); val.value = fmt(d, v); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); apply(v - d.step * k, true); val.value = fmt(d, v); }
    else if (e.key === 'Enter') { val.blur(); }
    else if (e.key === 'Escape') { val.value = fmt(d, v); val.blur(); }
    e.stopPropagation();
  });
  val.addEventListener('blur', () => {
    const s = val.value.replace(',', '.').replace(/[^\d.\-]/g, '');
    if (s !== '' && !isNaN(+s)) apply(d.pct ? +s / 100 : +s, true);
    val.value = fmt(d, v);
  });
  el.addEventListener('dblclick', e => { if (e.target !== val) apply(d.def, true); });
  val.addEventListener('dblclick', () => apply(d.def, true));
  return el;
}

export function chips(options: { v: string; label: string }[], value: string, set: (v: string) => void, cls = ''): HTMLElement {
  const el = h('div', { class: 'chips ' + cls });
  for (const o of options) {
    const b = h('button', { type: 'button', class: o.v === value ? 'on' : '' }, o.label);
    b.addEventListener('click', () => {
      el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      set(o.v);
    });
    el.append(b);
  }
  return el;
}

const SWATCHES = ['#050506', '#e9e6df', '#5a0e25', '#1f3fd1', '#ff3d7f', '#39ff88'];

export function color(value: string, set: Setter): HTMLElement {
  const inp = h('input', { type: 'color', value }) as HTMLInputElement;
  const sw = h('label', { class: 'sw' }, inp);
  sw.style.background = value;
  const hex = h('input', { class: 'hex', type: 'text', value, spellcheck: 'false', maxlength: '7' }) as HTMLInputElement;
  const apply = (c: string, commit: boolean) => { sw.style.background = c; inp.value = c; hex.value = c; set(c, commit); };
  inp.addEventListener('input', () => apply(inp.value, false));
  inp.addEventListener('change', () => apply(inp.value, true));
  hex.addEventListener('keydown', e => e.stopPropagation());
  hex.addEventListener('change', () => {
    let c = hex.value.trim();
    if (!c.startsWith('#')) c = '#' + c;
    if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + [...c.slice(1)].map(x => x + x).join('');
    if (/^#[0-9a-f]{6}$/i.test(c)) apply(c.toLowerCase(), true); else hex.value = inp.value;
  });
  const sws = h('div', { class: 'swatches' });
  for (const s of SWATCHES) {
    const b = h('button', { type: 'button', title: s, 'aria-label': 'Barva ' + s });
    b.style.background = s;
    b.style.outline = '1px solid var(--faint)';
    b.addEventListener('click', () => apply(s, true));
    sws.append(b);
  }
  return h('div', { class: 'col' }, sw, hex, sws);
}

export function text(value: string, multiline: boolean, max: number, set: Setter): HTMLElement {
  const el = (multiline ? h('textarea', { class: 'txt', rows: '2', maxlength: String(max), spellcheck: 'false' }) : h('input', { class: 'txt', type: 'text', maxlength: String(max), spellcheck: 'false' })) as HTMLInputElement | HTMLTextAreaElement;
  el.value = value;
  el.addEventListener('input', () => set(el.value, false));
  el.addEventListener('change', () => set(el.value, true));
  el.addEventListener('keydown', e => e.stopPropagation());
  return el;
}

/** jeden řádek parametru podle schématu */
export function paramRow(d: ParamDef, p: Params, set: Setter): HTMLElement {
  const v = p[d.key];
  let ctl: HTMLElement;
  switch (d.type) {
    case 'range': ctl = slider(d, v as number, set); break;
    case 'seed': {
      ctl = h('div', { class: 'chips' });
      const lab = h('span', { class: 'vis' }, String(v));
      const b = h('button', { type: 'button' }, 'Nový');
      b.addEventListener('click', () => { const n = Math.floor(Math.random() * 9999); lab.textContent = String(n); set(n, true); });
      ctl.append(lab, b);
      break;
    }
    case 'choice': ctl = chips(d.options, v as string, x => set(x, true)); break;
    case 'bool': ctl = chips([{ v: '1', label: 'Zap' }, { v: '0', label: 'Vyp' }], v ? '1' : '0', x => set(x === '1', true)); break;
    case 'color': ctl = color(v as string, set); break;
    case 'text': ctl = text(v as string, !!d.multiline, d.maxLength || 200, set); break;
  }
  const full = d.type === 'text' || (d.type === 'choice' && d.options.length > 3);
  return h('div', { class: 'row' + (full ? ' full' : '') }, h('label', {}, d.label), ctl);
}

/** skupiny parametrů pod nadpisy */
export function paramGroups(defs: ParamDef[], p: Params, set: (k: string, v: number | string | boolean, commit: boolean) => void): HTMLElement {
  const wrap = h('div');
  const groups = new Map<string, ParamDef[]>();
  for (const d of defs) {
    if (d.when && !d.when(p)) continue;
    const g = d.group || '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(d);
  }
  for (const [g, ds] of groups) {
    const box = h('div', { class: 'grp' });
    if (g) box.append(h('div', { class: 'gl' }, g));
    for (const d of ds) box.append(paramRow(d, p, (v, c) => set(d.key, v, c)));
    wrap.append(box);
  }
  return wrap;
}
