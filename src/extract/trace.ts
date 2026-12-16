// Skeleton -> polyline tahy: trasování, spojení přerušených úseků, RDP, pořadí kreslení.
import { Mask, components } from './imgops';

export type Path = number[]; // [x0,y0,x1,y1,...] v pixelech masky

const NB = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export function traceSkeleton(sk: Mask, w: number, h: number, minPx: number): Path[] {
  // pryč s drobnými kousky skeletonu
  const { lab, comps } = components(sk, w, h, true);
  const small = new Set<number>();
  for (const c of comps) if (c.area < minPx) small.add(c.label);
  if (small.size) for (let i = 0; i < w * h; i++) if (sk[i] && small.has(lab[i])) sk[i] = 0;

  const vis = new Uint8Array(w * h);
  const nbrs = (p: number): number[] => {
    const x = p % w, y = (p - x) / w, o: number[] = [];
    for (const [dx, dy] of NB) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = yy * w + xx;
      if (sk[q]) o.push(q);
    }
    return o;
  };
  const deg = new Uint8Array(w * h);
  const pix: number[] = [];
  for (let i = 0; i < w * h; i++) if (sk[i]) { deg[i] = nbrs(i).length; pix.push(i); }

  const raw: number[][] = [];
  const walk = (s: number) => {
    let cur = [s];
    vis[s] = 1;
    const branch: [number, number][] = [];
    for (;;) {
      const last = cur[cur.length - 1];
      const nx = nbrs(last).filter(q => !vis[q]);
      if (nx.length) {
        if (cur.length > 2) {
          const a = cur[cur.length - 3];
          const dx = (last % w) - (a % w), dy = Math.floor(last / w) - Math.floor(a / w);
          const lx = last % w, ly = Math.floor(last / w);
          nx.sort((p, q) => -(((p % w) - lx) * dx + (Math.floor(p / w) - ly) * dy) + (((q % w) - lx) * dx + (Math.floor(q / w) - ly) * dy));
        } else {
          // preferuj 4-sousedy (hladší start)
          nx.sort((p, q) => (Math.abs(p - last) === 1 || Math.abs(p - last) === w ? 0 : 1) - (Math.abs(q - last) === 1 || Math.abs(q - last) === w ? 0 : 1));
        }
        for (let k = 1; k < nx.length; k++) branch.push([last, nx[k]]);
        vis[nx[0]] = 1;
        // sousedy, které už jsou zároveň sousedy vybraného bodu, nepouštěj jako větve
        cur.push(nx[0]);
      } else {
        if (cur.length > 1) raw.push(cur);
        let found = false;
        while (branch.length) {
          const [a, b] = branch.pop()!;
          if (!vis[b]) { vis[b] = 1; cur = [a, b]; found = true; break; }
        }
        if (!found) return;
      }
    }
  };
  // start z koncových bodů (deg 1), pak zbylé smyčky
  const ends = pix.filter(p => deg[p] === 1);
  // nejníž položený konec (typicky stonek) první
  ends.sort((a, b) => b - a);
  for (const p of ends) if (!vis[p]) walk(p);
  for (const p of pix) if (!vis[p]) walk(p);

  const out: Path[] = [];
  for (const r of raw) {
    const p: Path = [];
    for (const q of r) p.push((q % w) + 0.5, Math.floor(q / w) + 0.5);
    out.push(p);
  }
  return out;
}

export function pathLen(p: Path): number {
  let L = 0;
  for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return L;
}

function reversePath(p: Path): Path {
  const o: Path = [];
  for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]);
  return o;
}

/** směr na konci cesty (průměr přes několik bodů) */
function endDir(p: Path, atEnd: boolean, k = 6): [number, number] {
  const n = p.length / 2;
  const m = Math.min(k, n - 1);
  if (m < 1) return [0, 0];
  let ax, ay, bx, by;
  if (atEnd) { ax = p[(n - 1 - m) * 2]; ay = p[(n - 1 - m) * 2 + 1]; bx = p[(n - 1) * 2]; by = p[(n - 1) * 2 + 1]; }
  else { ax = p[m * 2]; ay = p[m * 2 + 1]; bx = p[0]; by = p[1]; }
  const l = Math.hypot(bx - ax, by - ay) || 1;
  return [(bx - ax) / l, (by - ay) / l];
}

/** Spojí úseky, jejichž konce jsou blízko a míří k sobě (přerušený tah tužky). */
export function joinPaths(paths: Path[], gap: number): Path[] {
  let ps = paths.slice();
  let merged = true;
  let guard = 0;
  while (merged && guard++ < 6) {
    merged = false;
    const used = new Uint8Array(ps.length);
    const res: Path[] = [];
    for (let i = 0; i < ps.length; i++) {
      if (used[i]) continue;
      let a = ps[i];
      used[i] = 1;
      let extended = true;
      while (extended) {
        extended = false;
        let best = -1, bestScore = Infinity, bestRev = false, bestFront = false;
        const ends: [boolean, number, number, [number, number]][] = [
          [true, a[a.length - 2], a[a.length - 1], endDir(a, true)],
          [false, a[0], a[1], endDir(a, false)],
        ];
        for (let j = 0; j < ps.length; j++) {
          if (used[j]) continue;
          const b = ps[j];
          const bEnds: [boolean, number, number, [number, number]][] = [
            [false, b[0], b[1], endDir(b, false)],
            [true, b[b.length - 2], b[b.length - 1], endDir(b, true)],
          ];
          for (const [aEnd, ax, ay, ad] of ends) {
            for (const [bEnd, bx, by, bd] of bEnds) {
              const d = Math.hypot(bx - ax, by - ay);
              if (d > gap) continue;
              // směr: konec a by měl mířit k b, b z místa navazovat ven
              const vx = d > 0.01 ? (bx - ax) / d : ad[0], vy = d > 0.01 ? (by - ay) / d : ad[1];
              const align = ad[0] * vx + ad[1] * vy; // >0 dobře
              const cont = -(ad[0] * bd[0] + ad[1] * bd[1]); // konce proti sobě => pokračování
              if (d > 2 && align < 0.3) continue;
              if (cont < 0.2) continue;
              const score = d * (2 - cont);
              if (score < bestScore) { bestScore = score; best = j; bestFront = !aEnd; bestRev = aEnd ? bEnd : !bEnd; }
            }
          }
        }
        if (best >= 0) {
          let b = ps[best];
          used[best] = 1;
          if (bestRev) b = reversePath(b);
          a = bestFront ? b.concat(a) : a.concat(b);
          extended = true;
          merged = true;
        }
      }
      res.push(a);
    }
    ps = res;
  }
  return ps;
}

/** Ramer–Douglas–Peucker (iterativně) */
export function rdp(p: Path, eps: number): Path {
  const n = p.length / 2;
  if (n < 3) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const e2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[i * 2] - ax, py = p[i * 2 + 1] - ay;
      let d2: number;
      if (L2 < 1e-9) d2 = px * px + py * py;
      else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
        const qx = px - t * dx, qy = py - t * dy;
        d2 = qx * qx + qy * qy;
      }
      if (d2 > md) { md = d2; mi = i; }
    }
    if (md > e2 && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const o: Path = [];
  for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]);
  return o;
}

/** Pořadí kreslení: od nejdelšího tahu, pak vždy nejbližší konec (případně otočit). */
export function orderPaths(paths: Path[]): Path[] {
  if (!paths.length) return [];
  const rest = paths.slice();
  const lens = rest.map(pathLen);
  let bi = 0;
  for (let i = 1; i < rest.length; i++) if (lens[i] > lens[bi]) bi = i;
  let cur = rest[bi];
  // nejdelší tah začni dole (jako stonek – kreslí se odspodu nahoru)
  if (cur[1] < cur[cur.length - 1]) cur = reversePath(cur);
  rest.splice(bi, 1);
  const out: Path[] = [cur];
  while (rest.length) {
    const ex = cur[cur.length - 2], ey = cur[cur.length - 1];
    let best = 0, bd = Infinity, rev = false;
    for (let i = 0; i < rest.length; i++) {
      const p = rest[i];
      const d0 = (p[0] - ex) ** 2 + (p[1] - ey) ** 2;
      const d1 = (p[p.length - 2] - ex) ** 2 + (p[p.length - 1] - ey) ** 2;
      if (d0 < bd) { bd = d0; best = i; rev = false; }
      if (d1 < bd) { bd = d1; best = i; rev = true; }
    }
    cur = rev ? reversePath(rest[best]) : rest[best];
    rest.splice(best, 1);
    out.push(cur);
  }
  return out;
}
