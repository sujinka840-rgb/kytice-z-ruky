// Základní rastrové operace (bez OpenCV). Vše nad typovanými poli, běží ve workeru.

export type Mask = Uint8Array; // 0/1

/** Gauss aproximovaný třemi průchody box blur (O(n) bez ohledu na sigma). */
export function gaussBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const n = 3;
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  for (const s of sizes) {
    const r = (s - 1) >> 1;
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
}

function boxH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
  const iarr = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    // okraj: zrcadlení přes clamp
    for (let x = -r - 1; x < r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      acc += src[row + Math.min(w - 1, x + r)] - src[row + Math.max(0, x - r - 1)];
      dst[row + x] = acc * iarr;
    }
  }
}
function boxV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
  const iarr = 1 / (r + r + 1);
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r - 1; y < r; y++) acc += src[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      acc += src[Math.min(h - 1, y + r) * w + x] - src[Math.max(0, y - r - 1) * w + x];
      dst[y * w + x] = acc * iarr;
    }
  }
}

export interface Comp { label: number; area: number; x0: number; y0: number; x1: number; y1: number }

/** Spojité komponenty (8-okolí). Vrací labely (0 = pozadí) a statistiky. */
export function components(m: Mask, w: number, h: number, conn8 = true): { lab: Int32Array; comps: Comp[] } {
  const lab = new Int32Array(w * h);
  const comps: Comp[] = [];
  const stack = new Int32Array(w * h);
  let next = 1;
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || lab[i]) continue;
    const c: Comp = { label: next, area: 0, x0: w, y0: h, x1: -1, y1: -1 };
    let sp = 0;
    stack[sp++] = i;
    lab[i] = next;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      c.area++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          if (!conn8 && dx && dy) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (m[q] && !lab[q]) { lab[q] = next; stack[sp++] = q; }
        }
      }
    }
    comps.push(c);
    next++;
  }
  return { lab, comps };
}

// ---------- Euklidovská distanční transformace (Felzenszwalb & Huttenlocher) ----------
const INF = 1e20;
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** Vzdálenost (px) každého pixelu k nejbližšímu pixelu, kde feature(i) je true. */
export function edt(w: number, h: number, feature: (i: number) => boolean): Float32Array {
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = feature(i) ? 0 : INF;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) f[x] = g[row + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[row + x] = Math.sqrt(d[x]);
  }
  return out;
}

/** Vyplnění děr: vše, co není dosažitelné z okraje přes pozadí, je uvnitř. */
export function fillHoles(m: Mask, w: number, h: number): Mask {
  const out = new Uint8Array(w * h).fill(1);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const push = (i: number) => { if (!m[i] && out[i]) { out[i] = 0; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp) {
    const p = stack[--sp];
    const x = p % w, y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  return out;
}

/** Morfologické zavření kruhovým prvkem o poloměru r (přes EDT, přesné). */
export function closeDisc(m: Mask, w: number, h: number, r: number): Mask {
  if (r < 0.5) return m.slice();
  const dOut = edt(w, h, i => m[i] === 1);
  const dil = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dil[i] = dOut[i] <= r ? 1 : 0;
  const dBack = edt(w, h, i => dil[i] === 0);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = dBack[i] > r ? 1 : 0;
  // okraj obrazu se při erozi chová jako popředí, proto OR s původní maskou
  for (let i = 0; i < w * h; i++) if (m[i]) out[i] = 1;
  return out;
}

export function dilateDisc(m: Mask, w: number, h: number, r: number): Mask {
  if (r < 0.5) return m.slice();
  const d = edt(w, h, i => m[i] === 1);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = d[i] <= r ? 1 : 0;
  return out;
}

/** Zhang–Suen ztenčení na 1px skeleton. */
export function zhangSuen(src: Mask, w: number, h: number): Mask {
  const m = src.slice();
  for (let x = 0; x < w; x++) { m[x] = 0; m[(h - 1) * w + x] = 0; }
  for (let y = 0; y < h; y++) { m[y * w] = 0; m[y * w + w - 1] = 0; }
  const del: number[] = [];
  let changed = true;
  // kandidáti: jen pixely popředí, ať neprocházíme celý obraz pořád dokola
  let cand: number[] = [];
  for (let i = 0; i < w * h; i++) if (m[i]) cand.push(i);
  while (changed) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      del.length = 0;
      for (const i of cand) {
        if (!m[i]) continue;
        const p2 = m[i - w], p3 = m[i - w + 1], p4 = m[i + 1], p5 = m[i + w + 1];
        const p6 = m[i + w], p7 = m[i + w - 1], p8 = m[i - 1], p9 = m[i - w - 1];
        const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (B < 2 || B > 6) continue;
        const A = (+(!p2 && p3)) + (+(!p3 && p4)) + (+(!p4 && p5)) + (+(!p5 && p6)) +
          (+(!p6 && p7)) + (+(!p7 && p8)) + (+(!p8 && p9)) + (+(!p9 && p2));
        if (A !== 1) continue;
        if (step === 0) { if (p2 * p4 * p6 || p4 * p6 * p8) continue; }
        else { if (p2 * p4 * p8 || p2 * p6 * p8) continue; }
        del.push(i);
      }
      if (del.length) changed = true;
      for (const i of del) m[i] = 0;
    }
    cand = cand.filter(i => m[i]);
  }
  return m;
}

/** Otsu práh pro hodnoty 0..255 */
export function otsu(hist: Float64Array | number[]): number {
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) { total += hist[i]; sum += i * hist[i]; }
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; th = t; }
  }
  return th;
}

/** Zmenšení binární masky plošným průměrem (tenké tahy neztratíme: práh nízko). */
export function downscaleMask(m: Mask, w: number, h: number, nw: number, nh: number, th = 0.3): Mask {
  const out = new Uint8Array(nw * nh);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let s = 0, c = 0;
      for (let yy = y0; yy < y1 && yy < h; yy++) for (let xx = x0; xx < x1 && xx < w; xx++) { s += m[yy * w + xx]; c++; }
      out[y * nw + x] = c && s / c >= th ? 1 : 0;
    }
  }
  return out;
}
