import type { LineGeom, DrawEnv } from '../types';

/** viditelná část tahu i (animace kreslení) */
export function visiblePath(g: LineGeom, i: number): Float32Array | null {
  const p = g.paths[i], v = g.vis[i];
  if (v <= 0 || p.length < 4) return null;
  if (v >= 1) return p;
  const c = g.cum[i];
  const L = c[c.length - 1] * v;
  let k = 1;
  while (k < c.length && c[k] < L) k++;
  if (k >= c.length) return p;
  const t = (L - c[k - 1]) / (c[k] - c[k - 1] || 1);
  const out = new Float32Array(k * 2 + 2);
  out.set(p.subarray(0, k * 2));
  out[k * 2] = p[(k - 1) * 2] + (p[k * 2] - p[(k - 1) * 2]) * t;
  out[k * 2 + 1] = p[(k - 1) * 2 + 1] + (p[k * 2 + 1] - p[(k - 1) * 2 + 1]) * t;
  return out;
}

/** délka viditelné části */
export function visLen(g: LineGeom, i: number): number {
  const c = g.cum[i];
  return c[c.length - 1] * Math.max(0, Math.min(1, g.vis[i]));
}

/** Tah polyline s barvou podél délky. Bez gradientu vše jednou cestou (rychlé). */
export function strokeAll(c: CanvasRenderingContext2D, g: LineGeom, env: DrawEnv, width: number, alpha = 1, offset?: (i: number, k: number, x: number, y: number) => [number, number]) {
  const grad = (env.common.grad as number) > 0.001 && env.common.c1 !== env.common.c2;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = width;
  c.globalAlpha = alpha;
  if (!grad) {
    c.strokeStyle = env.colorAt(0);
    c.beginPath();
    for (let i = 0; i < g.paths.length; i++) {
      const p = visiblePath(g, i);
      if (!p) continue;
      for (let k = 0; k < p.length; k += 2) {
        let x = p[k], y = p[k + 1];
        if (offset) [x, y] = offset(i, k >> 1, x, y);
        k ? c.lineTo(x, y) : c.moveTo(x, y);
      }
    }
    c.stroke();
  } else {
    for (let i = 0; i < g.paths.length; i++) {
      const p = visiblePath(g, i);
      if (!p) continue;
      const n = p.length / 2;
      const chunk = Math.max(4, Math.ceil(n / 10));
      for (let s = 0; s < n - 1; s += chunk) {
        const e = Math.min(n - 1, s + chunk);
        const u = g.u0[i] + (g.u1[i] - g.u0[i]) * ((s + e) / 2 / Math.max(1, n - 1));
        c.strokeStyle = env.colorAt(u);
        c.beginPath();
        for (let k = s; k <= e; k++) {
          let x = p[k * 2], y = p[k * 2 + 1];
          if (offset) [x, y] = offset(i, k, x, y);
          k === s ? c.moveTo(x, y) : c.lineTo(x, y);
        }
        c.stroke();
      }
    }
  }
  c.globalAlpha = 1;
}

/** bod a tečna v délce s podél tahu */
export function sampleAt(p: Float32Array, cum: Float32Array, s: number, out: Float32Array) {
  let lo = 1, hi = cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m + 1; else hi = m; }
  const k = Math.max(1, lo);
  const t = (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
  const ax = p[(k - 1) * 2], ay = p[(k - 1) * 2 + 1], bx = p[k * 2], by = p[k * 2 + 1];
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
  out[0] = ax + dx * t; out[1] = ay + dy * t; out[2] = dx / l; out[3] = dy / l;
}

/** deterministický generátor (mulberry32) */
export function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 1D hladký šum */
export function noise1(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i;
  const h = (n: number) => { const s = Math.sin((n + seed * 57.1) * 127.1) * 43758.5453; return s - Math.floor(s); };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

/** GLSL: obecné vzorkování canvasové linky */
export const CANVAS_LINE_FRAG = `
vec4 style(vec2 p){
  vec2 q = warpP(p);
  return texture(u_lineTex, q/u_res);
}`;
