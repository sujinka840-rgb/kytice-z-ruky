// Časová osa oživení: kreslení tah po tahu -> rozkvět -> přání.
import type { State } from './state';
import type { Assets } from './assets';

export interface Timeline {
  /** pro každou kytku (index ve state.flowers): začátky a délky tahů v sekundách */
  starts: number[][];
  durs: number[][];
  drawEnd: number;
  bloomStart: number;
  bloomEnd: number;
  wishStart: number;
  wishEnd: number;
  total: number;
}

const plen = (p: Float32Array) => {
  let L = 0;
  for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return L;
};

export function buildTimeline(s: State, assets: Assets): Timeline {
  const D = s.anim.drawDur as number, pause = (s.anim.pause as number) / 1000;
  const lens: number[][] = s.flowers.map(f => {
    const a = assets.get(f.src);
    if (!a) return [];
    const k = f.s / a.h;
    return a.paths.map(p => plen(p) * k);
  });
  const total = lens.flat().reduce((x, y) => x + y, 0) || 1;
  const n = lens.flat().length;
  // pauzy nesmí sežrat víc než polovinu času
  const pz = Math.min(pause, (D * 0.5) / Math.max(1, n));
  const drawTime = Math.max(0.2, D - pz * n);
  let t = 0.3;
  const starts: number[][] = [], durs: number[][] = [];
  for (const L of lens) {
    const st: number[] = [], du: number[] = [];
    for (const l of L) {
      const d = (l / total) * drawTime;
      st.push(t); du.push(Math.max(0.016, d));
      t += d + pz;
    }
    starts.push(st); durs.push(du);
  }
  const drawEnd = t;
  const bd = s.anim.bloomDur as number;
  // rozkvět začíná chvilku před koncem kreslení
  const bloomStart = Math.max(0.3, drawEnd - Math.min(1, bd * 0.3));
  const bloomEnd = bloomStart + bd;
  // přání: začátek jako podíl cesty od začátku kreslení (0) po konec rozkvětu (1), délka v s
  const flowerEnd = Math.max(drawEnd, bloomEnd);
  const wishStart = 0.3 + Math.max(0, Math.min(1, s.wish.start as number)) * (flowerEnd - 0.3);
  const wishEnd = s.wish.on ? wishStart + Math.max(0.05, s.wish.dur as number) : wishStart;
  return { starts, durs, drawEnd, bloomStart, bloomEnd, wishStart, wishEnd, total: Math.max(drawEnd, bloomEnd, wishEnd) + 0.8 };
}

/** viditelnost tahů kytky v čase t (Infinity = hotovo) */
export function visFor(tl: Timeline | null, fi: number, nPaths: number, t: number): number[] {
  if (!tl || !isFinite(t) || !tl.starts[fi]) return new Array(nPaths).fill(1);
  const st = tl.starts[fi], du = tl.durs[fi];
  const o: number[] = [];
  for (let i = 0; i < nPaths; i++) o.push(st[i] === undefined ? 1 : Math.max(0, Math.min(1, (t - st[i]) / du[i])));
  return o;
}

/** 0..1 průběh rozkvětu (1 = plně) */
export function bloomProgress(tl: Timeline | null, t: number): number {
  if (!tl || !isFinite(t)) return 1;
  if (tl.bloomEnd <= tl.bloomStart) return t >= tl.bloomStart ? 1 : 0;
  const x = Math.max(0, Math.min(1, (t - tl.bloomStart) / (tl.bloomEnd - tl.bloomStart)));
  return 1 - Math.pow(1 - x, 2.2);
}

export function wishProgress(tl: Timeline | null, t: number): number {
  if (!tl || !isFinite(t)) return 1;
  if (tl.wishEnd <= tl.wishStart) return t >= tl.wishStart ? 1 : 0;
  return Math.max(0, Math.min(1, (t - tl.wishStart) / (tl.wishEnd - tl.wishStart)));
}
