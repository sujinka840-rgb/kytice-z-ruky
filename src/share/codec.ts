// Sdílení bez serveru: stav + tahy kresby -> binární balík -> deflate-raw -> base64url (#k=...).
import type { State } from '../state';
import { normalize } from '../state';
import type { Asset, Assets } from '../assets';
import { rdp } from '../extract/trace';

export interface CustomShape { id: string; name: string; w: number; h: number; sw: number; paths: Float32Array[] }
export interface Decoded { state: State; customs: CustomShape[] }

// ---------- varint ----------
class W {
  b: number[] = [];
  u(v: number) { v = Math.max(0, Math.floor(v)); while (v > 127) { this.b.push((v & 127) | 128); v = Math.floor(v / 128); } this.b.push(v); }
  s(v: number) { this.u(v < 0 ? -2 * v - 1 : 2 * v); }
  bytes(a: Uint8Array) { this.u(a.length); for (const x of a) this.b.push(x); }
}
class R {
  i = 0;
  constructor(public b: Uint8Array) {}
  u(): number { let v = 0, m = 1, x; do { if (this.i >= this.b.length) throw new Error('Poškozený odkaz'); x = this.b[this.i++]; v += (x & 127) * m; m *= 128; } while (x & 128); return v; }
  s(): number { const v = this.u(); return v & 1 ? -(v + 1) / 2 : v / 2; }
  bytes(): Uint8Array { const n = this.u(); const o = this.b.slice(this.i, this.i + n); this.i += n; return o; }
}

const Q = 4095;

function packPaths(w: W, c: CustomShape, eps: number) {
  const D = Math.max(c.w, c.h);
  const ps = c.paths.map(p => (eps > 0 ? Float32Array.from(rdp(Array.from(p), eps)) : p)).filter(p => p.length >= 4);
  w.u(ps.length);
  for (const p of ps) {
    const n = p.length / 2;
    w.u(n);
    let px = 0, py = 0;
    for (let i = 0; i < n; i++) {
      const x = Math.round((p[i * 2] / D) * Q), y = Math.round((p[i * 2 + 1] / D) * Q);
      w.s(x - px); w.s(y - py);
      px = x; py = y;
    }
  }
}
function unpackPaths(r: R, w: number, h: number): Float32Array[] {
  const D = Math.max(w, h);
  const n = r.u();
  const out: Float32Array[] = [];
  for (let k = 0; k < n; k++) {
    const m = r.u();
    const p = new Float32Array(m * 2);
    let x = 0, y = 0;
    for (let i = 0; i < m; i++) { x += r.s(); y += r.s(); p[i * 2] = (x / Q) * D; p[i * 2 + 1] = (y / Q) * D; }
    out.push(p);
  }
  return out;
}

async function deflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function inflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function b64url(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '==='.slice((t.length + 3) % 4));
  const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return o;
}

/** stav jen s aktivními styly (ostatní se doplní defaulty) */
export function slimState(s: State): unknown {
  const o: Record<string, unknown> = { ...s };
  for (const k of ['line', 'area', 'bg'] as const) o[k] = { ...s[k], p: { [s[k].style]: s[k].p[s[k].style] } };
  const fx: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s.fx)) if (v.on) fx[k] = v;
  o.fx = fx;
  return o;
}

export function customsOf(s: State, assets: Assets): CustomShape[] {
  const out: CustomShape[] = [];
  const seen = new Set<string>();
  for (const f of s.flowers) {
    if (seen.has(f.src)) continue;
    seen.add(f.src);
    const a: Asset | undefined = assets.get(f.src);
    if (!a || a.kind !== 'custom') continue;
    out.push({ id: a.id, name: a.name, w: a.w, h: a.h, sw: a.strokeW, paths: a.paths });
  }
  return out;
}

async function encodeWith(s: State, customs: CustomShape[], eps: number): Promise<string> {
  const w = new W();
  w.u(1); // verze
  w.bytes(new TextEncoder().encode(JSON.stringify(slimState(s))));
  w.u(customs.length);
  for (const c of customs) {
    w.bytes(new TextEncoder().encode(c.id));
    w.bytes(new TextEncoder().encode(c.name.slice(0, 40)));
    w.u(c.w); w.u(c.h); w.u(Math.round(c.sw * 10));
    packPaths(w, c, eps);
  }
  return b64url(await deflate(new Uint8Array(w.b)));
}

export interface Encoded { code: string; bytes: number; reduced: boolean }

/** Cíl ~8 KB. Když je kresba moc složitá, zjednoduší tahy (RDP s větší tolerancí). */
export async function encode(s: State, customs: CustomShape[], limit = 8000): Promise<Encoded> {
  let code = await encodeWith(s, customs, 0);
  let reduced = false;
  for (const eps of [1.2, 2, 3, 4.5]) {
    if (code.length <= limit || !customs.length) break;
    code = await encodeWith(s, customs, eps);
    reduced = true;
  }
  return { code, bytes: code.length, reduced };
}

export async function decode(code: string): Promise<Decoded> {
  const r = new R(await inflate(unb64url(code)));
  const ver = r.u();
  if (ver !== 1) throw new Error('Neznámá verze odkazu');
  const state = normalize(JSON.parse(new TextDecoder().decode(r.bytes())));
  const n = r.u();
  const customs: CustomShape[] = [];
  for (let i = 0; i < n; i++) {
    const id = new TextDecoder().decode(r.bytes());
    const name = new TextDecoder().decode(r.bytes());
    const w = r.u(), h = r.u(), sw = r.u() / 10;
    customs.push({ id, name, w, h, sw, paths: unpackPaths(r, w, h) });
  }
  return { state, customs };
}
