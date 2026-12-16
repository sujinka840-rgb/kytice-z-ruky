/// <reference lib="webworker" />
// Extrakce tvaru z kresby / fotky. Port logiky extract.py + skeletonizace a plocha.
import {
  gaussBlur, components, edt, fillHoles, closeDisc, dilateDisc, zhangSuen, otsu, downscaleMask, Mask,
} from './imgops';
import { traceSkeleton, joinPaths, rdp, orderPaths, pathLen, Path } from './trace';
import {
  ExtractOpts, ExtractResult, FieldResult, WorkerReq, WorkerRes, FIELD_RA, FIELD_RL, FIELD_RF, MASK_MAX,
} from './types';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function readImage(img: ImageBitmap, maxSide: number): { data: Uint8ClampedArray; w: number; h: number } {
  const s = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
  const oc = new OffscreenCanvas(w, h);
  const c = oc.getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, w, h);
  c.drawImage(img, 0, 0, w, h);
  return { data: c.getImageData(0, 0, w, h).data, w, h };
}

// ---------- barvy ----------
function srgb2lin(c: number) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
const LIN = new Float32Array(256).map((_, i) => srgb2lin(i));
function lab(r: number, g: number, b: number): [number, number, number] {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** autodetekce: barevná fotka květiny vs. kresba na papíře */
function detectMode(data: Uint8ClampedArray, w: number, h: number): 'drawing' | 'photo' {
  let chroma = 0, mid = 0, n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 20000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = (y * w + x) * 4;
    const [L, a, b] = lab(data[i], data[i + 1], data[i + 2]);
    if (Math.hypot(a, b) > 22) chroma++;
    if (L > 20 && L < 70) mid++;
    n++;
  }
  return chroma / n > 0.07 || mid / n > 0.35 ? 'photo' : 'drawing';
}

function applyCropErase(gray: Float32Array, w: number, h: number, o: ExtractOpts, white = 255) {
  if (o.crop) {
    const [a, b, c, d] = o.crop;
    const x0 = Math.floor(Math.min(a, c) * w), x1 = Math.ceil(Math.max(a, c) * w);
    const y0 = Math.floor(Math.min(b, d) * h), y1 = Math.ceil(Math.max(b, d) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      if (x < x0 || x >= x1 || y < y0 || y >= y1) gray[y * w + x] = white;
  }
  if (o.erase && o.erase.length) {
    const L = Math.max(w, h);
    for (let k = 0; k + 2 < o.erase.length; k += 3) {
      const cx = o.erase[k] * w, cy = o.erase[k + 1] * h, r = Math.max(1, o.erase[k + 2] * L);
      const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(w - 1, Math.ceil(cx + r));
      const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(h - 1, Math.ceil(cy + r));
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) gray[y * w + x] = white;
    }
  }
}

/** Kresba: port extract.py */
function drawingMask(data: Uint8ClampedArray, w: number, h: number, o: ExtractOpts): Mask {
  const n = w * h;
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  applyCropErase(g, w, h, o);
  const m = new Uint8Array(n);
  if (o.clean) {
    for (let i = 0; i < n; i++) m[i] = g[i] < 128 ? 1 : 0;
    const { lab, comps } = components(m, w, h);
    const kill = new Set(comps.filter(c => c.area < 3).map(c => c.label));
    if (kill.size) for (let i = 0; i < n; i++) if (m[i] && kill.has(lab[i])) m[i] = 0;
    return m;
  }
  // měřítko vůči originálním fotkám skic (~1900 px delší strana)
  const s = Math.max(w, h) / 1900;
  const bg = gaussBlur(g, w, h, Math.max(3, 25 * s));
  const th = o.threshold;
  for (let i = 0; i < n; i++) {
    const v = Math.min(255, (g[i] / (bg[i] + 1)) * 255);
    m[i] = v < th ? 1 : 0;
  }
  const { lab, comps } = components(m, w, h, true);
  const s2 = s * s;
  const kill = new Set<number>();
  const edge = Math.max(2, Math.round(2 * s));
  for (const c of comps) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, dens = c.area / (bw * bh);
    // velké husté plochy = stíny, flíčky
    if (c.area > 2000 * s2 && dens > 0.45) { kill.add(c.label); continue; }
    if (o.ignoreEdges && (c.x0 <= edge || c.y0 <= edge || c.x1 >= w - 1 - edge || c.y1 >= h - 1 - edge)) {
      if (dens > 0.25 && c.area > 400 * s2) { kill.add(c.label); continue; }
      // rám: stůl / okraj papíru kolem dokola
      if (bw > 0.6 * w || bh > 0.6 * h) { kill.add(c.label); continue; }
      // dlouhé rovné hrany papíru u okraje
      if (Math.max(bw, bh) > 0.5 * Math.max(w, h) && Math.min(bw, bh) < 12 * Math.max(1, s)) { kill.add(c.label); continue; }
    }
    if (!(c.area >= o.minDot * s2 || Math.max(bw, bh) >= 28 * s)) kill.add(c.label);
  }
  if (kill.size) for (let i = 0; i < n; i++) if (m[i] && kill.has(lab[i])) m[i] = 0;
  return m;
}

/** Fotka květiny: maska z Lab vzdálenosti od pozadí + saturace, linka z hran. */
function photoMasks(data: Uint8ClampedArray, w: number, h: number, o: ExtractOpts): { line: Mask; area: Mask } {
  const n = w * h;
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [l, a, b] = lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    L[i] = l; A[i] = a; B[i] = b;
  }
  // medián barvy okrajů
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  const bl: number[] = [], ba: number[] = [], bb: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= band && y >= band && x < w - band && y < h - band) continue;
    if ((x + y) % 2) continue;
    const i = y * w + x;
    bl.push(L[i]); ba.push(A[i]); bb.push(B[i]);
  }
  const med = (a: number[]) => { a.sort((p, q) => p - q); return a[a.length >> 1] || 0; };
  const mL = med(bl), mA = med(ba), mB = med(bb);
  const bgChroma = Math.hypot(mA, mB);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dl = L[i] - mL, da = A[i] - mA, db = B[i] - mB;
    const chroma = Math.hypot(A[i], B[i]);
    d[i] = Math.sqrt(dl * dl * 0.6 + da * da + db * db) + Math.max(0, chroma - bgChroma) * 0.6;
  }
  const ds = gaussBlur(d, w, h, Math.max(1, Math.max(w, h) / 400));
  // normalizace na 0..255 přes 99. percentil
  const sample = Array.from(ds.filter((_, i) => i % 7 === 0)).sort((a, b) => a - b);
  const p99 = sample[Math.floor(sample.length * 0.99)] || 1;
  const hist = new Float64Array(256);
  const q = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const v = Math.min(255, Math.round((ds[i] / p99) * 255)); q[i] = v; hist[v]++; }
  const t = otsu(hist) * (1.55 - o.maskSens * 1.1);
  let m: Mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) m[i] = q[i] > t ? 1 : 0;
  applyMaskCropErase(m, w, h, o);
  const R = Math.max(w, h) / 512;
  // otevření (šum pryč) a zavření (díry)
  m = dilateDisc(erodeDisc(m, w, h, 1.5 * R), w, h, 1.5 * R);
  m = closeDisc(m, w, h, 3 * R);
  const { lab: lb, comps } = components(m, w, h, true);
  if (comps.length) {
    const maxA = Math.max(...comps.map(c => c.area));
    const keep = new Set(comps.filter(c => c.area >= maxA * 0.12).map(c => c.label));
    for (let i = 0; i < n; i++) m[i] = m[i] && keep.has(lb[i]) ? 1 : 0;
  }
  m = fillHoles(m, w, h);

  // hrany: Sobel + NMS + hystereze
  const gs = gaussBlur(L, w, h, 1.1 * R);
  const mag = new Float32Array(n), dir = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = -gs[i - w - 1] - 2 * gs[i - 1] - gs[i + w - 1] + gs[i - w + 1] + 2 * gs[i + 1] + gs[i + w + 1];
    const gy = -gs[i - w - 1] - 2 * gs[i - w] - gs[i - w + 1] + gs[i + w - 1] + 2 * gs[i + w] + gs[i + w + 1];
    mag[i] = Math.hypot(gx, gy);
    const ang = ((Math.atan2(gy, gx) * 180) / Math.PI + 180) % 180;
    dir[i] = ang < 22.5 || ang >= 157.5 ? 0 : ang < 67.5 ? 1 : ang < 112.5 ? 2 : 3;
  }
  const inner = dilateDisc(m, w, h, 2 * R);
  const nms = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!inner[i]) continue;
    const v = mag[i];
    let a = 0, b = 0;
    switch (dir[i]) {
      case 0: a = mag[i - 1]; b = mag[i + 1]; break;
      case 1: a = mag[i - w - 1]; b = mag[i + w + 1]; break;
      case 2: a = mag[i - w]; b = mag[i + w]; break;
      default: a = mag[i - w + 1]; b = mag[i + w - 1];
    }
    if (v >= a && v >= b) nms[i] = v;
  }
  const vals = Array.from(nms.filter(v => v > 0)).sort((p, q2) => p - q2);
  const hiQ = 0.93 - o.edgeSens * 0.35;
  const hi = vals[Math.floor(vals.length * hiQ)] || 1;
  const lo = hi * 0.45;
  const e = new Uint8Array(n);
  const st: number[] = [];
  for (let i = 0; i < n; i++) if (nms[i] >= hi) { e[i] = 1; st.push(i); }
  while (st.length) {
    const p = st.pop()!;
    for (const dd of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) {
      const qq = p + dd;
      if (qq >= 0 && qq < n && !e[qq] && nms[qq] >= lo) { e[qq] = 1; st.push(qq); }
    }
  }
  // obrys masky je vždy součástí linky
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (m[i] && (!m[i - 1] || !m[i + 1] || !m[i - w] || !m[i + w])) e[i] = 1;
  }
  // drobné kousky hran pryč
  const { lab: le, comps: ce } = components(e, w, h, true);
  const killE = new Set(ce.filter(c => Math.max(c.x1 - c.x0, c.y1 - c.y0) < 6 * R).map(c => c.label));
  for (let i = 0; i < n; i++) if (e[i] && killE.has(le[i])) e[i] = 0;
  return { line: dilateDisc(e, w, h, 0.9 * R), area: m };
}

function erodeDisc(m: Mask, w: number, h: number, r: number): Mask {
  const d = edt(w, h, i => m[i] === 0);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = d[i] > r ? 1 : 0;
  return out;
}

function applyMaskCropErase(m: Mask, w: number, h: number, o: ExtractOpts) {
  const f = new Float32Array(w * h).fill(0);
  applyCropErase(f, w, h, o, 1);
  for (let i = 0; i < w * h; i++) if (f[i]) m[i] = 0;
}

/** ořez na obsah + okraj, zmenšení na MASK_MAX */
function cropScale(m: Mask, w: number, h: number, extra: Mask | null) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  const src = extra || m;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (src[y * w + x] || m[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('Na obrázku jsem nenašel žádnou kresbu. Zkus snížit práh nebo vypnout ignorování okrajů.');
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const pad = Math.round(Math.max(bw, bh) * 0.07) + 4;
  const cw = bw + pad * 2, ch = bh + pad * 2;
  const crop = (a: Mask) => {
    const o = new Uint8Array(cw * ch);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) o[(y + pad) * cw + x + pad] = a[(y + y0) * w + x + x0];
    return o;
  };
  let cm: Mask = crop(m), ce: Mask | null = extra ? crop(extra) : null;
  const s = Math.min(1, MASK_MAX / Math.max(cw, ch));
  let nw = cw, nh = ch;
  if (s < 1) {
    nw = Math.max(1, Math.round(cw * s)); nh = Math.max(1, Math.round(ch * s));
    cm = downscaleMask(cm, cw, ch, nw, nh, 0.28);
    if (ce) ce = downscaleMask(ce, cw, ch, nw, nh, 0.5);
  }
  const srcRect: [number, number, number, number] = [(x0 - pad) / w, (y0 - pad) / h, (x0 - pad + cw) / w, (y0 - pad + ch) / h];
  return { m: cm, extra: ce, w: nw, h: nh, srcRect };
}

function vectorize(line: Mask, w: number, h: number): { paths: Float32Array[]; strokeW: number } {
  const D = Math.max(w, h);
  // drobné zavření 3x3 jako v p_daisy2 (spojí roztřepené tahy)
  const cl = closeDisc(line, w, h, 1.0);
  const sk = zhangSuen(cl, w, h);
  // tloušťka tahu = 2 * průměrná vzdálenost skeletonu od pozadí
  const dIn = edt(w, h, i => cl[i] === 0);
  const ws: number[] = [];
  for (let i = 0; i < w * h; i++) if (sk[i]) ws.push(dIn[i]);
  ws.sort((a, b) => a - b);
  const strokeW = Math.max(1.2, Math.min(14, (ws[ws.length >> 1] || 1) * 2));
  let paths = traceSkeleton(sk, w, h, Math.max(6, Math.round(D * 0.012)));
  paths = paths.filter(p => p.length >= 6);
  paths = joinPaths(paths, Math.max(3, strokeW * 2.2 + D * 0.004));
  paths = paths.map(p => rdp(p, 0.75)).filter(p => pathLen(p) > Math.max(4, D * 0.006));
  paths = orderPaths(paths);
  return { paths: paths.map(p => Float32Array.from(p)), strokeW };
}

function extract(img: ImageBitmap, o: ExtractOpts): ExtractResult {
  const t0 = performance.now();
  const maxSide = o.clean ? 1200 : 1600;
  const { data, w, h } = readImage(img, maxSide);
  const mode: 'drawing' | 'photo' = o.clean ? 'drawing' : o.mode === 'auto' ? detectMode(data, w, h) : o.mode;
  let line: Mask, area: Mask | null = null;
  if (mode === 'photo') {
    // fotka: maska a hrany v nižším rozlišení (rychlost ~1 s)
    const ps = Math.min(1, 900 / Math.max(w, h));
    const pw = Math.round(w * ps), ph = Math.round(h * ps);
    const d2 = ps < 1 ? readImage(img, Math.max(pw, ph)).data : data;
    const r = photoMasks(d2, pw, ph, o);
    line = r.line; area = r.area;
    const c = cropScale(line, pw, ph, area);
    return finish(c.m, c.extra, c.w, c.h, mode, c.srcRect, t0);
  }
  line = drawingMask(data, w, h, o);
  const c = cropScale(line, w, h, null);
  return finish(c.m, null, c.w, c.h, mode, c.srcRect, t0);
}

function finish(line: Mask, area: Mask | null, w: number, h: number, mode: 'drawing' | 'photo', srcRect: [number, number, number, number], t0: number): ExtractResult {
  const { paths, strokeW } = vectorize(line, w, h);
  return { w, h, line, baseArea: area, paths, strokeW, mode, srcRect, ms: performance.now() - t0 };
}

/** Rekonstrukce masky z tahů (sdílený odkaz). */
function fromPaths(w: number, h: number, paths: Float32Array[], strokeW: number): ExtractResult {
  const t0 = performance.now();
  const oc = new OffscreenCanvas(w, h);
  const c = oc.getContext('2d', { willReadFrequently: true })!;
  c.strokeStyle = '#000';
  c.lineWidth = strokeW;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (const p of paths) {
    c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    if (p.length === 2) c.lineTo(p[0] + 0.1, p[1]);
  }
  c.stroke();
  const d = c.getImageData(0, 0, w, h).data;
  const line = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) line[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  return { w, h, line, baseArea: null, paths, strokeW, mode: 'drawing', srcRect: [0, 0, 1, 1], ms: performance.now() - t0 };
}

/** Plocha odvozená z tvaru + distanční pole (RGBA). */
function field(w: number, h: number, line: Mask, baseArea: Mask | null, closing: number): FieldResult {
  const t0 = performance.now();
  const n = w * h, D = Math.max(w, h);
  const r = (closing * D) / 1024;
  let area: Mask;
  if (baseArea) {
    area = r > 0.5 ? closeDisc(baseArea, w, h, r * 0.5) : baseArea.slice();
  } else {
    area = fillHoles(closeDisc(line, w, h, r), w, h);
  }
  for (let i = 0; i < n; i++) if (line[i]) area[i] = 1;
  const aIn = edt(w, h, i => area[i] === 0);
  const aOut = edt(w, h, i => area[i] === 1);
  const lIn = edt(w, h, i => line[i] === 0);
  const lOut = edt(w, h, i => line[i] === 1);
  const RA = FIELD_RA * D, RL = FIELD_RL * D, RF = FIELD_RF * D;
  const f = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const sa = area[i] ? aIn[i] - 0.5 : 0.5 - aOut[i];
    const sl = line[i] ? lIn[i] - 0.5 : 0.5 - lOut[i];
    f[i * 4] = 128 + (sa / RA) * 127;
    f[i * 4 + 1] = 128 + (sl / RL) * 127;
    f[i * 4 + 2] = 255 - (lOut[i] / RF) * 255;
    f[i * 4 + 3] = 255;
  }
  return { w, h, field: f, part: partMap(w, h, area), ms: performance.now() - t0 };
}

/**
 * Rozpoznání květu vs. stonku a listů: „lokální tloušťka“ tvaru = poloměr největšího vepsaného kruhu,
 * který bod obsahuje. Květ je tlustý, stonek a listy tenké. Výsledek normalizovaný 0..1 vůči nejtlustšímu místu
 * (v shaderu se prahuje sliderem). Počítá se ve zmenšenině (~256 px) a zpět se rozšíří, aby pokryla i obrys.
 */
function partMap(w: number, h: number, area: Mask): Uint8ClampedArray {
  const D = Math.max(w, h);
  const q = Math.max(1, Math.ceil(D / 256));
  const w2 = Math.ceil(w / q), h2 = Math.ceil(h / q);
  const a2 = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let c = 0, t = 0;
    for (let yy = y * q; yy < Math.min(h, y * q + q); yy++) for (let xx = x * q; xx < Math.min(w, x * q + q); xx++) { c += area[yy * w + xx]; t++; }
    a2[y * w2 + x] = c * 2 >= t ? 1 : 0;
  }
  const d = edt(w2, h2, i => a2[i] === 0);
  const T = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const i = y * w2 + x, r = d[i];
    if (r < 0.75) continue;
    let isMax = true;
    for (let dy = -1; dy <= 1 && isMax; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w2 && yy < h2 && d[yy * w2 + xx] > r + 1e-3) { isMax = false; break; }
    }
    if (!isMax) continue;
    const R = Math.ceil(r), r2 = (r + 0.5) * (r + 0.5);
    for (let dy = -R; dy <= R; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= h2) continue;
      for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= w2 || dx * dx + dy * dy > r2) continue;
        const j = yy * w2 + xx; if (T[j] < r) T[j] = r;
      }
    }
  }
  let mx = 0;
  for (let i = 0; i < T.length; i++) if (T[i] > mx) mx = T[i];
  // vyhlazení uvnitř tvaru (normalizovaná konvoluce): drobné cípky okvětí u květu patří ke květu,
  // dlouhý tenký stonek a listy zůstanou nízko
  const M = new Float32Array(w2 * h2), GM = new Float32Array(w2 * h2);
  for (let i = 0; i < w2 * h2; i++) { M[i] = a2[i]; GM[i] = a2[i] ? (mx > 0 ? T[i] / mx : 0) : 0; }
  const sg = Math.max(2, Math.max(w2, h2) * 0.022);
  const bM = gaussBlur(M, w2, h2, sg), bG = gaussBlur(GM, w2, h2, sg);
  const G = new Float32Array(w2 * h2);
  let gm = 0;
  for (let i = 0; i < w2 * h2; i++) if (a2[i]) { G[i] = bG[i] / Math.max(bM[i], 1e-3); if (G[i] > gm) gm = G[i]; }
  if (gm > 0) for (let i = 0; i < w2 * h2; i++) G[i] /= gm;
  // mimo tvar: hladké pokračování (normalizovaná konvoluce ve dvou měřítkách) – rozšířená plocha
  // i záře kolem květu dědí barvu květu, kolem stonku barvu stonku
  const GM2 = new Float32Array(w2 * h2);
  for (let i = 0; i < w2 * h2; i++) GM2[i] = a2[i] ? G[i] : 0;
  const s1 = sg * 3, s2 = sg * 10;
  const m1 = gaussBlur(M, w2, h2, s1), g1 = gaussBlur(GM2, w2, h2, s1);
  const m2 = gaussBlur(M, w2, h2, s2), g2 = gaussBlur(GM2, w2, h2, s2);
  for (let i = 0; i < w2 * h2; i++) {
    if (a2[i]) continue;
    const v2 = m2[i] > 1e-5 ? g2[i] / m2[i] : 0;
    const v1 = m1[i] > 1e-5 ? g1[i] / m1[i] : v2;
    const t = Math.min(1, m1[i] * 8);
    G[i] = v1 * t + v2 * (1 - t);
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(h2 - 1, Math.max(0, (y + 0.5) / q - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h2 - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(w2 - 1, Math.max(0, (x + 0.5) / q - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w2 - 1, x0 + 1), tx = fx - x0;
      const v = (G[y0 * w2 + x0] * (1 - tx) + G[y0 * w2 + x1] * tx) * (1 - ty) + (G[y1 * w2 + x0] * (1 - tx) + G[y1 * w2 + x1] * tx) * ty;
      const k = (y * w + x) * 4;
      out[k] = out[k + 1] = out[k + 2] = v * 255;
      out[k + 3] = 255;
    }
  }
  return out;
}

ctx.onmessage = (ev: MessageEvent<WorkerReq>) => {
  const q = ev.data;
  try {
    let res: ExtractResult | FieldResult;
    const tr: Transferable[] = [];
    if (q.type === 'extract') {
      const r = extract(q.image, q.opts);
      q.image.close();
      tr.push(r.line.buffer as ArrayBuffer);
      if (r.baseArea) tr.push(r.baseArea.buffer as ArrayBuffer);
      res = r;
    } else if (q.type === 'fromPaths') {
      const r = fromPaths(q.w, q.h, q.paths, q.strokeW);
      tr.push(r.line.buffer as ArrayBuffer);
      res = r;
    } else {
      const r = field(q.w, q.h, q.line, q.baseArea, q.closing);
      tr.push(r.field.buffer as ArrayBuffer, r.part.buffer as ArrayBuffer);
      res = r;
    }
    const msg: WorkerRes = { id: q.id, ok: true, result: res };
    ctx.postMessage(msg, tr);
  } catch (e) {
    const msg: WorkerRes = { id: q.id, ok: false, error: e instanceof Error ? e.message : String(e) };
    ctx.postMessage(msg);
  }
};

export {};
