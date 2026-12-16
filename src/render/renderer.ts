// Render pipeline: PODKLAD -> PLOCHA -> LINKA -> PŘÁNÍ -> efekty. Každá vrstva = fragment shader.
import { GL, FBO, Tex, Prog } from './gl';
import type { State, FlowerObj } from '../state';
import { WISH_FONTS } from '../state';
import type { Assets, Asset } from '../assets';
import { COMMON, FX, styleOf } from '../layers/registry';
import type { LayerKind, StyleDef, FxDef, LineGeom, DrawEnv } from '../layers/types';
import { LAYER_PRELUDE, LAYER_MAIN, LAYER_MAIN_FX, FX_PRELUDE, FX_MAIN, uniformDecls, NOISE } from '../layers/glsl';
import { AREA_GLSL } from '../layers/common';
import { ParamDef, Params, hexToRgb } from '../schema';
import { FIELD_RA, FIELD_RL, FIELD_RF } from '../extract/types';
import { Timeline, visFor, bloomProgress, wishProgress } from '../anim';
import { mulberry, noise1 } from '../layers/line/util';

export interface FrameIn {
  s: State;
  assets: Assets;
  W: number;
  H: number;
  time: number;
  /** čas animace v s; Infinity = finální stav */
  t: number;
  tl: Timeline | null;
  mouse: { x: number; y: number; amp: number };
  /** nižší kvalita během tažení slideru */
  draft?: boolean;
}

const BG_MAIN = `
void main(){
  vec2 p = v_uv*u_res;
  vec4 c = style(fracWarp(p));
  c.rgb += (hash12(p + u_seed*13.7) - .5) * u_grain * .16 * c.a;
  float v = length((v_uv - .5)*vec2(u_res.x/u_res.y, 1.))*1.35;
  c.rgb *= 1. - u_vignette*smoothstep(.35, 1.1, v)*.75;
  fragColor = compose(c);
}`;

const COPY = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 fragColor; uniform sampler2D u_src;
void main(){ fragColor = texture(u_src, v_uv); }`;

const BLUR = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 fragColor; uniform sampler2D u_src; uniform vec2 u_step;
void main(){
  vec4 acc = vec4(0.); float ws = 0.;
  for(int i = -12; i <= 12; i++){
    float w = exp(-float(i*i)/72.);
    acc += texture(u_src, v_uv + u_step*float(i)) * w; ws += w;
  }
  fragColor = acc/ws;
}`;

const BRIGHT = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 fragColor; uniform sampler2D u_src; uniform float u_thr;
${NOISE}
void main(){ vec4 c = texture(u_src, v_uv); float l = luma(c.rgb); fragColor = c*smoothstep(u_thr, u_thr + .25, l); }`;

const TEXT_FRAG = `vec4 style(vec2 p){ return texture(u_aux, p/u_res); }`;

function setParams(gl: GL, pr: Prog, defs: ParamDef[], p: Params) {
  for (const d of defs) {
    const v = p[d.key];
    switch (d.type) {
      case 'color': gl.v3(pr, 'u_' + d.key, hexToRgb(v as string)); break;
      case 'choice': gl.i(pr, 'u_' + d.key, Math.max(0, d.options.findIndex(o => o.v === v))); break;
      case 'bool': gl.f(pr, 'u_' + d.key, v ? 1 : 0); break;
      case 'text': break;
      default: gl.f(pr, 'u_' + d.key, v as number);
    }
  }
}

function chaikin(p: Float32Array, it: number): Float32Array {
  let a = p;
  for (let k = 0; k < it; k++) {
    const n = a.length / 2;
    if (n < 3) return a;
    const o = new Float32Array((n - 1) * 4);
    let j = 0;
    o[j++] = a[0]; o[j++] = a[1];
    for (let i = 0; i < n - 1; i++) {
      const x0 = a[i * 2], y0 = a[i * 2 + 1], x1 = a[i * 2 + 2], y1 = a[i * 2 + 3];
      if (i > 0) { o[j++] = 0.75 * x0 + 0.25 * x1; o[j++] = 0.75 * y0 + 0.25 * y1; }
      if (i < n - 2) { o[j++] = 0.25 * x0 + 0.75 * x1; o[j++] = 0.25 * y0 + 0.75 * y1; }
    }
    o[j++] = a[(n - 1) * 2]; o[j++] = a[(n - 1) * 2 + 1];
    a = o.slice(0, j);
  }
  return a;
}

export function flowerMatrix(f: FlowerObj, a: { w: number; h: number }, W: number, H: number): DOMMatrix {
  const k = (f.s * H) / a.h;
  return new DOMMatrix().translate(f.x * W, f.y * H).rotate((f.rot * 180) / Math.PI).scale(k).translate(-a.w / 2, -a.h / 2);
}

export class Renderer {
  gl: GL;
  private A: FBO | null = null;
  private B: FBO | null = null;
  private halfA: FBO | null = null;
  private halfB: FBO | null = null;
  private glowRes: FBO | null = null;
  /** vrstva vykreslená samostatně (pro rozmazání celé vrstvy) */
  private C: FBO | null = null;
  /** pyramida zmenšenin pro velké rozmazání: [i] = 1/2^(i+1) */
  private pyrA: FBO[] = [];
  private pyrB: FBO[] = [];
  private size = [0, 0];
  private fieldCv = document.createElement('canvas');
  private partCv = document.createElement('canvas');
  private partTex: Tex;
  private hasPart = false;
  private lineCv = document.createElement('canvas');
  private textCv = document.createElement('canvas');
  private fieldTex: Tex;
  private lineTex: Tex;
  private textTex: Tex;
  private auxTex: Tex;
  private auxNearest: Tex;
  private empty: Tex;
  private fieldKey = '';
  private lineKey = '';
  private auxKey = '';
  private textKey = '';
  private nChars = 1;
  private auxSize = [1, 1];
  private geomCache = new Map<string, { paths: Float32Array[]; cum: Float32Array[] }>();
  private hasField = false;
  private dispMean = 800;
  /** poslední chyba shaderu (pro UI) */
  error = '';

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new GL(canvas);
    this.fieldTex = this.gl.texture(1, 1);
    this.partTex = this.gl.texture(1, 1);
    this.lineTex = this.gl.texture(1, 1);
    this.textTex = this.gl.texture(1, 1);
    this.auxTex = this.gl.texture(1, 1);
    this.auxNearest = this.gl.texture(1, 1, { nearest: true });
    this.empty = this.gl.texture(1, 1);
  }

  private ensure(W: number, H: number) {
    if (this.size[0] === W && this.size[1] === H) return;
    const g = this.gl;
    g.freeFbo(this.A); g.freeFbo(this.B); g.freeFbo(this.halfA); g.freeFbo(this.halfB); g.freeFbo(this.glowRes); g.freeFbo(this.C);
    for (const x of [...this.pyrA, ...this.pyrB]) g.freeFbo(x);
    this.pyrA = []; this.pyrB = [];
    this.A = g.fbo(W, H);
    this.B = g.fbo(W, H);
    this.C = g.fbo(W, H);
    const hw = Math.ceil(W / 2), hh = Math.ceil(H / 2);
    this.halfA = g.fbo(hw, hh);
    this.halfB = g.fbo(hw, hh);
    this.glowRes = g.fbo(hw, hh);
    this.size = [W, H];
    this.fieldKey = this.lineKey = this.auxKey = this.textKey = '';
  }

  private layerProg(kind: LayerKind, st: StyleDef): Prog {
    const defs = [...COMMON[kind], ...st.params];
    const frag = LAYER_PRELUDE + uniformDecls(defs) + (kind === 'area' ? AREA_GLSL : '') + st.frag + (kind === 'bg' ? BG_MAIN : LAYER_MAIN_FX);
    return this.gl.program(kind + ':' + st.id, frag);
  }
  private fxProg(fx: FxDef): Prog {
    return this.gl.program('fx:' + fx.id, FX_PRELUDE + fx.frag + FX_MAIN);
  }

  // ---------- scéna: distanční pole ----------
  private composeField(f: FrameIn) {
    const { s, assets, W, H } = f;
    const closing = s.area.common.closing as number;
    const parts: string[] = [];
    const items: { a: Asset; fo: FlowerObj; cv: HTMLCanvasElement; pc: HTMLCanvasElement | null }[] = [];
    let dsum = 0, dn = 0;
    for (const fo of s.flowers) {
      const a = assets.get(fo.src);
      if (!a) continue;
      dsum += Math.max(a.w, a.h) * ((fo.s * H) / a.h); dn++;
      const cv = assets.field(a, closing);
      if (!cv) continue;
      const pc = assets.part(a, closing);
      items.push({ a, fo, cv, pc });
      parts.push(`${a.id}.${a.ver}.${cv.width}.${pc ? 'p' : ''}.${fo.x.toFixed(4)},${fo.y.toFixed(4)},${fo.rot.toFixed(4)},${fo.s.toFixed(4)}`);
    }
    this.dispMean = dn ? dsum / dn : 0.9 * H;
    const fs = Math.min(1, 1600 / Math.max(W, H)) * (f.draft ? 0.5 : 1);
    const fw = Math.max(1, Math.round(W * fs)), fh = Math.max(1, Math.round(H * fs));
    const key = `${fw}x${fh}|${closing}|${parts.join('|')}`;
    if (key === this.fieldKey) return;
    this.fieldKey = key;
    const cv = this.fieldCv;
    cv.width = fw; cv.height = fh;
    const c = cv.getContext('2d')!;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, fw, fh);
    c.globalCompositeOperation = 'lighten';
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    for (const it of items) {
      const m = new DOMMatrix().scale(fs).multiply(flowerMatrix(it.fo, it.a, W, H));
      c.setTransform(m);
      c.drawImage(it.cv, 0, 0);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.hasField = items.length > 0;
    this.gl.upload(this.fieldTex, cv);
    // mapa květ/stonek ve stejné geometrii
    const pcv = this.partCv;
    pcv.width = fw; pcv.height = fh;
    const pctx = pcv.getContext('2d')!;
    // průhledné pozadí: alfa = „tady je nějaká kytka“; mimo masky se barva stonku nepoužije
    pctx.globalCompositeOperation = 'source-over';
    pctx.clearRect(0, 0, fw, fh);
    pctx.globalCompositeOperation = 'lighten';
    pctx.imageSmoothingEnabled = true;
    this.hasPart = items.length > 0 && items.every(it => it.pc);
    for (const it of items) {
      if (!it.pc) continue;
      pctx.setTransform(new DOMMatrix().scale(fs).multiply(flowerMatrix(it.fo, it.a, W, H)));
      pctx.drawImage(it.pc, 0, 0);
    }
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    this.gl.upload(this.partTex, pcv);
  }

  // ---------- linka: geometrie ----------
  private geom(fo: FlowerObj, a: Asset, W: number, H: number, common: Params): { paths: Float32Array[]; cum: Float32Array[] } {
    const sm = common.smooth as number, ro = common.rough as number, seed = common.seed as number;
    const key = `${a.id}.${a.ver}|${fo.x},${fo.y},${fo.rot},${fo.s}|${W}x${H}|${sm}|${ro}|${seed}`;
    const hit = this.geomCache.get(key);
    if (hit) return hit;
    const m = flowerMatrix(fo, a, W, H);
    const px = Math.min(W, H) / 1080;
    const it = Math.round(sm * 3);
    const paths: Float32Array[] = [], cum: Float32Array[] = [];
    a.paths.forEach((p, pi) => {
      const t = new Float32Array(p.length);
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i], y = p[i + 1];
        t[i] = m.a * x + m.c * y + m.e;
        t[i + 1] = m.b * x + m.d * y + m.f;
      }
      let q = chaikin(t, it);
      const n = q.length / 2;
      let c = new Float32Array(n);
      for (let i = 1; i < n; i++) c[i] = c[i - 1] + Math.hypot(q[i * 2] - q[i * 2 - 2], q[i * 2 + 1] - q[i * 2 - 1]);
      if (ro > 0.001 && n > 1) {
        const r = q.slice();
        for (let i = 0; i < n; i++) {
          const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
          const dx = q[i1 * 2] - q[i0 * 2], dy = q[i1 * 2 + 1] - q[i0 * 2 + 1], l = Math.hypot(dx, dy) || 1;
          const off = (noise1(c[i] / (16 * px), seed + pi * 1.7) - 0.5) * 2 * ro * 7 * px + (noise1(c[i] / (4 * px), seed * 3 + pi) - 0.5) * ro * 2.4 * px;
          r[i * 2] += (-dy / l) * off;
          r[i * 2 + 1] += (dx / l) * off;
        }
        q = r;
        c = new Float32Array(n);
        for (let i = 1; i < n; i++) c[i] = c[i - 1] + Math.hypot(q[i * 2] - q[i * 2 - 2], q[i * 2 + 1] - q[i * 2 - 1]);
      }
      paths.push(q); cum.push(c);
    });
    const res = { paths, cum };
    if (this.geomCache.size > 40) this.geomCache.clear();
    this.geomCache.set(key, res);
    return res;
  }

  private colorAt(common: Params) {
    const c1 = hexToRgb(common.c1 as string), c2 = hexToRgb(common.c2 as string), g = common.grad as number;
    return (u: number) => {
      const t = Math.max(0, Math.min(1, u)) * g;
      const r = c1[0] + (c2[0] - c1[0]) * t, gg = c1[1] + (c2[1] - c1[1]) * t, b = c1[2] + (c2[2] - c1[2]) * t;
      return `rgb(${(r * 255) | 0},${(gg * 255) | 0},${(b * 255) | 0})`;
    };
  }

  /** vrací true, pokud je linková textura platná (styl kreslí do canvasu nebo reveal) */
  private composeLine(f: FrameIn, st: StyleDef, revealOn: boolean): boolean {
    const { s, assets, W, H, t, tl } = f;
    if (!st.draw && !revealOn) return false;
    const common = s.line.common;
    const p = s.line.p[st.id];
    const px = Math.min(W, H) / 1080;
    const geoms: { g: { paths: Float32Array[]; cum: Float32Array[] }; vis: number[]; a: Asset; fo: FlowerObj }[] = [];
    let total = 0;
    s.flowers.forEach((fo, fi) => {
      const a = assets.get(fo.src);
      if (!a) return;
      const g = this.geom(fo, a, W, H, common);
      const vis = visFor(tl, fi, g.paths.length, t);
      for (const c of g.cum) total += c[c.length - 1] || 0;
      geoms.push({ g, vis, a, fo });
    });
    const visKey = geoms.map(x => x.vis.reduce((q, v) => q + v, 0).toFixed(3)).join(',');
    const key = `${W}x${H}|${st.id}|${revealOn}|${JSON.stringify(common)}|${JSON.stringify(p)}|${geoms.map(x => `${x.a.id}.${x.a.ver}.${x.fo.x},${x.fo.y},${x.fo.rot},${x.fo.s}`).join('|')}|${visKey}`;
    if (key === this.lineKey) return true;
    this.lineKey = key;
    const cv = this.lineCv;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    // jednotná geometrie přes všechny kytky (barva podél celkové délky)
    const merged: LineGeom = { paths: [], cum: [], u0: [], u1: [], vis: [] };
    let acc = 0;
    for (const x of geoms) {
      x.g.paths.forEach((pp, i) => {
        const L = x.g.cum[i][x.g.cum[i].length - 1] || 0;
        merged.paths.push(pp); merged.cum.push(x.g.cum[i]);
        merged.u0.push(acc / (total || 1)); acc += L; merged.u1.push(acc / (total || 1));
        merged.vis.push(x.vis[i] ?? 1);
      });
    }
    if (revealOn && !st.draw) {
      // odhalovací maska pro Originál: silné tahy v pořadí kreslení
      const env: DrawEnv = { px, common: { ...common, grad: 0 }, colorAt: () => '#fff', rnd: mulberry(1), time: f.time };
      const wMax = Math.max(...geoms.map(x => x.a.strokeW * ((x.fo.s * H) / x.a.h)), 2);
      strokeReveal(c, merged, wMax * 2.2 + 6 * px, env);
    } else if (st.draw) {
      const env: DrawEnv = { px, common, colorAt: this.colorAt(common), rnd: mulberry(common.seed as number), time: f.time };
      st.draw(c, merged, p, env);
    }
    this.gl.upload(this.lineTex, cv, true);
    return true;
  }

  // ---------- pomocné textury ----------
  private composeAux(f: FrameIn, st: StyleDef, bloomR: number) {
    const s = f.s, p = s.area.p[st.id], com = s.area.common;
    if (st.aux === 'ascii') {
      let chars: string;
      if (p.mode === 'text') chars = String(s.wish.text || 'kytice').replace(/\s+/g, '');
      else chars = String(p.chars || ' .:-=+*#%@');
      if (p.mode === 'chars') chars = chars.replace(/\s+/g, '');
      if (!chars.length) chars = '*';
      chars = [...chars].slice(0, 96).join('');
      const fam = p.font === 'vt' ? 'VT323' : p.font === 'silk' ? 'Silkscreen' : 'IBM Plex Mono';
      const font = `${p.font === 'silk' ? 44 : 64}px "${fam}"`;
      const ready = document.fonts.check(font);
      const key = `ascii|${chars}|${font}|${ready}`;
      if (key === this.auxKey) return;
      if (!ready) document.fonts.load(font, chars).then(() => { this.auxKey = ''; });
      this.auxKey = key;
      const arr = [...chars];
      const gw = 48, gh = 80;
      const cv = document.createElement('canvas');
      cv.width = gw * arr.length; cv.height = gh;
      const c = cv.getContext('2d')!;
      c.fillStyle = '#fff';
      c.font = font;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      arr.forEach((ch, i) => c.fillText(ch, i * gw + gw / 2, gh * 0.54));
      this.gl.upload(this.auxTex, cv);
      this.nChars = arr.length;
      this.auxSize = [cv.width, cv.height];
      return;
    }
    if (st.aux === 'dither' && (p.algo === 'fs' || p.algo === 'atkinson')) {
      const { W, H } = f;
      const px = Math.min(W, H) / 1080;
      const cell = Math.max(1, Math.round((p.pixel as number) * px));
      const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
      const key = `dither|${this.fieldKey}|${gw}x${gh}|${JSON.stringify(p)}|${com.expand},${com.soft},${com.seed}|${bloomR.toFixed(1)}`;
      if (key === this.auxKey) return;
      this.auxKey = key;
      const sc = document.createElement('canvas');
      sc.width = gw; sc.height = gh;
      const c = sc.getContext('2d', { willReadFrequently: true })!;
      c.imageSmoothingEnabled = true;
      c.drawImage(this.fieldCv, 0, 0, gw, gh);
      const d = c.getImageData(0, 0, gw, gh).data;
      const RA = FIELD_RA * this.dispMean, RF = FIELD_RF * this.dispMean;
      const L = (p.tones as number) - 1;
      const grad = p.grad as number, thr = p.thr as number, nz = p.noise as number;
      const ex = (com.expand as number) * px, so = (com.soft as number) * px + 0.75;
      const v = new Float32Array(gw * gh);
      const seed = com.seed as number;
      for (let i = 0; i < gw * gh; i++) {
        let sd0 = (d[i * 4] / 255 - 0.5) * 2 * RA;
        if (sd0 < -0.85 * RA) sd0 = Math.min(sd0, -(1 - d[i * 4 + 2] / 255) * RF);
        const sd = sd0 + ex;
        let cov = sd <= -so ? 0 : sd >= so ? 1 : smooth((sd + so) / (2 * so));
        if (bloomR < 1e5) {
          const far = (1 - d[i * 4 + 2] / 255) * RF;
          cov *= 1 - smooth(Math.max(0, Math.min(1, (far - (bloomR - 40 * px)) / (40 * px))));
        }
        const depth = Math.max(0, Math.min(1, sd / Math.max(1, RA)));
        let t = cov * (1 + (0.12 + 0.88 * smooth(depth) - 1) * grad);
        const x = i % gw, y = (i - x) / gw;
        t += (vnoise2((x * cell) / (70 * px) + seed, (y * cell) / (70 * px) + seed) - 0.5) * nz * cov;
        v[i] = cov > 0.002 ? (t + (0.5 - thr) * 0.8) * L : -1;
      }
      const out = new Uint8Array(gw * gh * 4);
      const atk = p.algo === 'atkinson';
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        if (v[i] < -0.5) continue;
        const old = v[i];
        const q = Math.max(0, Math.min(L, Math.round(old)));
        const e = old - q;
        out[i * 4] = Math.round((q / L) * 255);
        out[i * 4 + 3] = 255;
        const add = (dx: number, dy: number, w: number) => {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= gw || yy >= gh) return;
          const j = yy * gw + xx;
          if (v[j] > -0.5) v[j] += e * w;
        };
        if (atk) { const w = 1 / 8; add(1, 0, w); add(2, 0, w); add(-1, 1, w); add(0, 1, w); add(1, 1, w); add(0, 2, w); }
        else { add(1, 0, 7 / 16); add(-1, 1, 3 / 16); add(0, 1, 5 / 16); add(1, 1, 1 / 16); }
      }
      this.gl.uploadBytes(this.auxNearest, gw, gh, out);
      this.auxSize = [gw, gh];
    }
  }

  private composeText(f: FrameIn): boolean {
    const w = f.s.wish;
    const wishOn = !!w.on && !!String(w.text).trim();
    const sigOn = !!w.sigOn;
    if (!wishOn && !sigOn) return false;
    const { W, H } = f;
    const prog = wishProgress(f.tl, f.t);
    const px = Math.min(W, H) / 1080;
    const fam = WISH_FONTS.find(x => x.v === w.font)?.css || 'serif';
    const size = (w.size as number) * px;
    const font = `${w.font === 'cormorant' ? '500 italic ' : w.font === 'manrope' ? '600 ' : ''}${size}px ${fam}`;
    const sigLines = signatureLines(w);
    const sigFont = `800 ${(w.sigSize as number) * px}px "Manrope"`;
    const ready = (!wishOn || document.fonts.check(font, String(w.text))) && (!sigOn || document.fonts.check(sigFont, sigLines.join('')));
    const key = `${W}x${H}|${JSON.stringify(w)}|${prog.toFixed(3)}|${ready}`;
    if (key === this.textKey) return true;
    if (!ready) {
      Promise.all([wishOn ? document.fonts.load(font, String(w.text)) : null, sigOn ? document.fonts.load(sigFont, sigLines.join('')) : null, document.fonts.load(`600 12px "Manrope"`)])
        .then(() => { this.textKey = ''; });
    }
    this.textKey = key;
    const cv = this.textCv;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, W, H);
    if (wishOn) drawWish(c, w, W, H, font, size, prog);
    if (sigOn) {
      const b = hexToRgb(f.s.bg.common.c1 as string);
      const auto = 0.299 * b[0] + 0.587 * b[1] + 0.114 * b[2] > 0.5 ? '#1c1a1d' : '#ece8e0';
      drawSignature(c, w, W, H, px, w.sigAutoC ? auto : (w.sigColor as string));
    }
    this.gl.upload(this.textTex, cv, true);
    return true;
  }

  private blur(src: Tex, radiusPx: number, W: number, H: number): FBO {
    const g = this.gl;
    const pr = g.program('blur', BLUR);
    g.use(pr);
    const hw = this.halfA!.w, hh = this.halfA!.h;
    const sp = Math.max(0.5, radiusPx / 12);
    g.tex(pr, 'u_src', 0, src);
    g.f(pr, 'u_flip', 0);
    g.v2(pr, 'u_step', sp / W, 0);
    g.draw(this.halfA, hw, hh);
    g.tex(pr, 'u_src', 0, this.halfA);
    g.v2(pr, 'u_step', 0, sp / H);
    g.draw(this.glowRes, hw, hh);
    return this.glowRes!;
  }

  /**
   * Velké gaussovské rozmazání (sigma ≈ R/2) přes pyramidu zmenšenin:
   * zdroj se půlí (bilineárně = průměr 2×2), dokud krok vzorku nevyjde ~1–2 texely, pak separabilní blur.
   */
  private blurBig(src: Tex, R: number): FBO {
    const g = this.gl;
    const [W, H] = this.size;
    const sp = Math.max(0.5, R / 12);
    const n = Math.max(1, Math.min(7, Math.floor(Math.log2(sp))));
    const lvl = (arr: FBO[], i: number) => {
      if (!arr[i]) arr[i] = g.fbo(Math.max(1, Math.ceil(W / 2 ** (i + 1))), Math.max(1, Math.ceil(H / 2 ** (i + 1))));
      return arr[i];
    };
    const cp = g.program('copy', COPY);
    g.use(cp);
    g.f(cp, 'u_flip', 0);
    let cur: Tex = src;
    for (let i = 0; i < n; i++) {
      const t = lvl(this.pyrA, i);
      g.tex(cp, 'u_src', 0, cur);
      g.draw(t, t.w, t.h);
      cur = t;
    }
    const a = lvl(this.pyrA, n - 1), b = lvl(this.pyrB, n - 1);
    const pr = g.program('blur', BLUR);
    g.use(pr);
    g.f(pr, 'u_flip', 0);
    g.tex(pr, 'u_src', 0, a);
    g.v2(pr, 'u_step', sp / W, 0);
    g.draw(b, b.w, b.h);
    g.tex(pr, 'u_src', 0, b);
    g.v2(pr, 'u_step', 0, sp / H);
    g.draw(a, a.w, a.h);
    return a;
  }

  render(f: FrameIn, toScreen = true) {
    const { s, W, H } = f;
    const g = this.gl, gl = g.gl;
    this.ensure(W, H);
    this.error = '';
    const px = Math.min(W, H) / 1080;
    this.composeField(f);
    const RA = FIELD_RA * this.dispMean, RL = FIELD_RL * this.dispMean, RF = FIELD_RF * this.dispMean;
    const bp = bloomProgress(f.tl, f.t);
    const bloomR = bp >= 1 ? 1e6 : bp * RF * 1.05;

    let src = this.A!, dst = this.B!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, src.fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const common = (pr: Prog, opacity: number, blend: string, under: Tex | null = null) => {
      g.f(pr, 'u_flip', 0);
      g.tex(pr, 'u_dst', 0, under || src);
      g.tex(pr, 'u_field', 1, this.fieldTex);
      g.v2(pr, 'u_res', W, H);
      g.f(pr, 'u_px', px);
      g.f(pr, 'u_time', f.time);
      g.f(pr, 'u_opacity', opacity);
      g.i(pr, 'u_blend', ['normal', 'multiply', 'screen', 'add'].indexOf(blend));
      g.f(pr, 'u_RA', RA); g.f(pr, 'u_RL', RL); g.f(pr, 'u_RF', RF);
      g.v2(pr, 'u_mouse', f.mouse.x, f.mouse.y);
      g.f(pr, 'u_mouseAmp', f.mouse.amp * (s.anim.interact as number));
      g.f(pr, 'u_idle', s.anim.idle as number);
      g.f(pr, 'u_bloom', bloomR);
      g.f(pr, 'u_hasField', this.hasField ? 1 : 0);
      g.tex(pr, 'u_part', 5, this.partTex);
      g.i(pr, 'u_mouseMode', ['ripple', 'pixel', 'blur', 'shatter'].indexOf(s.anim.mouseMode as string));
      g.f(pr, 'u_mouseR', s.anim.mouseR as number);
      g.f(pr, 'u_partOn', 0); g.f(pr, 'u_partShow', 0); g.f(pr, 'u_fOn', 0);
    };
    const swap = () => { const t = src; src = dst; dst = t; };

    const order: LayerKind[] = ['bg', 'area', 'line'];
    for (const kind of order) {
      const L = s[kind];
      if (!L.on || L.style === 'none') continue;
      const st = styleOf(kind, L.style);
      let pr: Prog;
      try { pr = this.layerProg(kind, st); } catch (e) { this.error = String(e); continue; }
      // 1) příprava textur (upload a blur mění vazby texturových jednotek, proto před bindováním)
      let lineOk = false, revealOn = false;
      let glowTex: Tex = this.empty;
      if (kind === 'line') {
        const anim = isFinite(f.t) && !!f.tl && f.t < f.tl.drawEnd + 0.05;
        revealOn = !st.draw && anim;
        lineOk = this.composeLine(f, st, revealOn);
        if (st.glow && lineOk) glowTex = this.blur(this.lineTex, ((L.p[st.id].radius as number) || 16) * px, W, H);
      }
      if (kind === 'area' && st.aux) this.composeAux(f, st, bloomR);
      // 2) průchod (s rozmazáním vrstvy: nejdřív samostatně do C, pak blur a složení)
      const lb = ((L.common.lblur as number) || 0) * px;
      const sep = lb > 0.5;
      g.use(pr);
      common(pr, sep ? 1 : L.opacity, sep ? 'normal' : L.blend, sep ? this.empty : null);
      setParams(g, pr, COMMON[kind], L.common);
      setParams(g, pr, st.params, L.p[st.id]);
      const cm = L.common;
      if (kind !== 'bg' && this.hasPart) {
        g.f(pr, 'u_partOn', cm.stemOn ? 1 : 0);
        g.f(pr, 'u_partShow', cm.stemShow ? 1 : 0);
        g.v3(pr, 'u_partC', hexToRgb(cm.stemC as string));
        g.v3(pr, 'u_partRef', hexToRgb(cm.c1 as string));
        g.f(pr, 'u_partMix', cm.stemMix as number);
        g.f(pr, 'u_partThr', cm.stemThr as number);
      }
      g.f(pr, 'u_fOn', cm.fnOn ? 1 : 0);
      g.f(pr, 'u_fAmt', cm.fnAmt as number);
      g.f(pr, 'u_fScale', cm.fnScale as number);
      g.f(pr, 'u_fOct', cm.fnOct as number);
      g.f(pr, 'u_fWarp', cm.fnWarp as number);
      g.f(pr, 'u_fSpeed', cm.fnSpeed as number);
      g.tex(pr, 'u_lineTex', 2, lineOk ? this.lineTex : this.empty);
      g.tex(pr, 'u_glowTex', 3, glowTex);
      g.f(pr, 'u_revealOn', revealOn ? 1 : 0);
      if (kind === 'area' && st.aux) {
        g.tex(pr, 'u_aux', 4, st.aux === 'dither' ? this.auxNearest : this.auxTex);
        g.v2(pr, 'u_auxSize', this.auxSize[0], this.auxSize[1]);
        g.f(pr, 'u_nChars', this.nChars);
      } else g.tex(pr, 'u_aux', 4, this.empty);
      if (sep) {
        g.draw(this.C, W, H);
        const bt = this.blurBig(this.C!, lb);
        const tp = g.program('text', LAYER_PRELUDE + TEXT_FRAG + LAYER_MAIN);
        g.use(tp);
        common(tp, L.opacity, L.blend);
        g.tex(tp, 'u_aux', 4, bt);
        g.draw(dst, W, H);
      } else g.draw(dst, W, H);
      swap();
    }

    // přání: standardně až nad efekty (čitelné), volitelně pod nimi
    const drawText = () => {
      if (!this.composeText(f)) return;
      const pr = this.gl.program('text', LAYER_PRELUDE + TEXT_FRAG + LAYER_MAIN);
      g.use(pr);
      common(pr, 1, 'normal');
      g.tex(pr, 'u_aux', 4, this.textTex);
      g.draw(dst, W, H);
      swap();
    };
    const textUnderFx = !!s.wish.fx;
    if (textUnderFx) drawText();

    // efekty
    for (const fx of FX) {
      const st = s.fx[fx.id];
      if (!st?.on) continue;
      let pr: Prog;
      try { pr = this.fxProg(fx); } catch (e) { this.error = String(e); continue; }
      let blurTex: Tex = this.empty;
      if (fx.special === 'bloom') {
        const bpr = g.program('bright', BRIGHT);
        g.use(bpr);
        g.f(bpr, 'u_flip', 0);
        g.tex(bpr, 'u_src', 0, src);
        g.f(bpr, 'u_thr', st.p.thr as number);
        g.draw(this.halfB, this.halfB!.w, this.halfB!.h);
        blurTex = this.blur(this.halfB!, (st.p.radius as number) * px, W, H);
      }
      g.use(pr);
      g.f(pr, 'u_flip', 0);
      g.tex(pr, 'u_src', 0, src);
      g.tex(pr, 'u_blurTex', 1, blurTex);
      g.v2(pr, 'u_res', W, H);
      g.f(pr, 'u_px', px);
      g.f(pr, 'u_time', f.time);
      setParams(g, pr, fx.params, st.p);
      g.draw(dst, W, H);
      swap();
    }

    if (!textUnderFx) drawText();

    if (toScreen) {
      const pr = g.program('copy', COPY);
      g.use(pr);
      g.f(pr, 'u_flip', 1);
      g.tex(pr, 'u_src', 0, src);
      g.draw(null, W, H);
    }
  }
}

function smooth(x: number) { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); }
function vnoise2(x: number, y: number) {
  const h = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

function strokeReveal(c: CanvasRenderingContext2D, g: LineGeom, width: number, _env: DrawEnv) {
  c.strokeStyle = '#fff';
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i < g.paths.length; i++) {
    const v = g.vis[i];
    if (v <= 0) continue;
    const p = g.paths[i], cu = g.cum[i];
    const L = cu[cu.length - 1] * v;
    c.moveTo(p[0], p[1]);
    for (let k = 1; k < cu.length; k++) {
      if (cu[k] <= L) c.lineTo(p[k * 2], p[k * 2 + 1]);
      else {
        const t = (L - cu[k - 1]) / (cu[k] - cu[k - 1] || 1);
        c.lineTo(p[k * 2 - 2] + (p[k * 2] - p[k * 2 - 2]) * t, p[k * 2 - 1] + (p[k * 2 + 1] - p[k * 2 - 1]) * t);
        break;
      }
    }
  }
  c.stroke();
}

/** Podpis: „KVÍTÍ Z RUKY“ + „OD: … · PRO: …“ – písmem popisků nástroje (Manrope, verzálky, prostrkané). */
export function signatureLines(w: Params): string[] {
  const from = String(w.sigFrom || '').trim(), to = String(w.sigTo || '').trim();
  const second = [from && `od: ${from}`, to && `pro: ${to}`].filter(Boolean).join('   ·   ');
  return second ? ['Kvítí z ruky', second] : ['Kvítí z ruky'];
}

export function drawSignature(c: CanvasRenderingContext2D, w: Params, W: number, H: number, px: number, color: string) {
  const lines = signatureLines(w).map(s => s.toLocaleUpperCase('cs'));
  const s1 = (w.sigSize as number) * px, s2 = s1 * 0.82;
  const m = Math.min(W, H) * 0.045;
  const corner = String(w.sigCorner || 'bl');
  const right = corner[1] === 'r', bottom = corner[0] === 'b';
  c.save();
  c.fillStyle = color;
  c.textBaseline = 'alphabetic';
  c.textAlign = right ? 'right' : 'left';
  const ls = (sz: number) => `${(sz * 0.18).toFixed(2)}px`;
  const gap = s1 * 0.55;
  // y účaří obou řádků
  const h = lines.length > 1 ? s1 + gap + s2 : s1;
  const top = bottom ? H - m - h : m;
  const x = right ? W - m : m;
  const cx = c as CanvasRenderingContext2D & { letterSpacing?: string };
  cx.font = `800 ${s1}px "Manrope"`;
  cx.letterSpacing = ls(s1);
  // prostrkání přidá mezeru i za poslední znak → u zarovnání vpravo ji kompenzuj
  c.fillText(lines[0], x + (right ? s1 * 0.18 : 0), top + s1 * 0.8);
  if (lines[1]) {
    cx.font = `600 ${s2}px "Manrope"`;
    cx.letterSpacing = ls(s2 * 0.8);
    c.globalAlpha = 0.85;
    c.fillText(lines[1], x + (right ? s2 * 0.144 : 0), top + s1 + gap + s2 * 0.8);
  }
  c.restore();
}

/** Přání s animací (po písmenech / psací stroj / fade). */
export function drawWish(c: CanvasRenderingContext2D, w: Params, W: number, H: number, font: string, size: number, prog: number) {
  const lines = String(w.text).split('\n');
  c.font = font;
  c.fillStyle = w.color as string;
  c.textBaseline = 'alphabetic';
  const lh = size * 1.12;
  const total = [...String(w.text).replace(/\n/g, '')].length || 1;
  const x0 = (w.x as number) * W, yb = (w.y as number) * H;
  const blockH = lh * lines.length;
  const anim = w.anim as string;
  let idx = 0;
  const shown = anim === 'type' ? Math.floor(prog * total + 0.0001) : total;
  lines.forEach((ln, li) => {
    const chars = [...ln];
    const lw = c.measureText(ln).width;
    let x = w.align === 'left' ? x0 : w.align === 'right' ? x0 - lw : x0 - lw / 2;
    const y = yb - blockH + lh * (li + 1) - size * 0.2;
    for (const ch of chars) {
      const cw = c.measureText(ch).width;
      let a = 1, dy = 0;
      if (anim === 'letters') {
        const st = (idx / total) * 0.75;
        const k = Math.max(0, Math.min(1, (prog - st) / 0.25));
        a = k; dy = (1 - k) * size * 0.25;
      } else if (anim === 'fade') a = prog;
      else if (anim === 'type') a = idx < shown ? 1 : 0;
      if (a > 0.003) {
        c.globalAlpha = a;
        c.fillText(ch, x, y + dy);
      }
      x += cw;
      idx++;
    }
    if (anim === 'type' && prog < 1 && idx >= shown && idx - chars.length <= shown) {
      // kurzor
      c.globalAlpha = Math.floor(performance.now() / 400) % 2 ? 1 : 0.2;
    }
  });
  c.globalAlpha = 1;
}
