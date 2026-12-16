// LINKA – styly. Každý styl = { id, label, params, frag, draw? }.
import type { StyleDef } from '../types';
import { CANVAS_LINE_FRAG, strokeAll, visiblePath, sampleAt, mulberry, noise1, visLen } from './util';

export const original: StyleDef = {
  id: 'original',
  label: 'Originál',
  params: [
    { key: 'pencil', label: 'Zrno tužky', type: 'range', min: 0, max: 1, step: 0.01, def: 0.15, pct: true, group: 'Originál' },
  ],
  // přesný tah z ruky: hranice z distančního pole linky (ostré v libovolném rozlišení)
  frag: `
vec4 style(vec2 p){
  vec2 q = warpP(p);
  float sd = sdLine(q) + (u_thick - 2.6)*.5*u_px;
  float a = smoothstep(-.75, .75, sd);
  if(u_revealOn > .5) a *= texture(u_lineTex, q/u_res).a;
  if(u_pencil > 0.){
    float g = vnoise(q/(1.3*u_px)) * .6 + vnoise(q/(5.*u_px)) * .4;
    a *= 1. - u_pencil * smoothstep(.25, .85, g);
  }
  vec3 col = mix(u_c1, u_c2, clamp(v_uv.y, 0., 1.) * u_grad);
  return vec4(col*a, a);
}`,
};

export const smooth: StyleDef = {
  id: 'smooth',
  label: 'Uhlazená',
  params: [
    { key: 'taper', label: 'Tlak (zúžení)', type: 'range', min: 0, max: 1, step: 0.01, def: 0.55, pct: true, group: 'Uhlazená' },
  ],
  frag: CANVAS_LINE_FRAG,
  draw(c, g, p, env) {
    const w = (env.common.thick as number) * env.px;
    const taper = p.taper as number;
    if (taper < 0.02) { strokeAll(c, g, env, w); return; }
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let i = 0; i < g.paths.length; i++) {
      const pp = visiblePath(g, i);
      if (!pp) continue;
      const cum = g.cum[i], L = cum[cum.length - 1] || 1, n = pp.length / 2;
      const rnd = mulberry(i * 7919 + (env.common.seed as number));
      const ph = rnd() * 6.28;
      for (let k = 1; k < n; k++) {
        const u = cum[Math.min(k, cum.length - 1)] / L;
        // tlak: zúžení na koncích + jemné kolísání jako u pera
        const pr = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.6) * (0.85 + 0.15 * Math.sin(u * 9 + ph));
        c.lineWidth = Math.max(0.4 * env.px, w * (1 - taper + taper * pr * 1.25));
        c.strokeStyle = env.colorAt(g.u0[i] + (g.u1[i] - g.u0[i]) * u);
        c.beginPath();
        c.moveTo(pp[k * 2 - 2], pp[k * 2 - 1]);
        c.lineTo(pp[k * 2], pp[k * 2 + 1]);
        c.stroke();
      }
    }
  },
};

export const fuzzy: StyleDef = {
  id: 'fuzzy',
  label: 'Roztřepená',
  params: [
    { key: 'flen', label: 'Délka vláken', type: 'range', min: 2, max: 60, step: 0.5, def: 13, unit: 'px', group: 'Vlákna' },
    { key: 'density', label: 'Hustota', type: 'range', min: 0.1, max: 3, step: 0.05, def: 1.1, pct: true, group: 'Vlákna' },
    { key: 'spread', label: 'Rozptyl', type: 'range', min: 0, max: 1, step: 0.01, def: 0.45, pct: true, group: 'Vlákna' },
    { key: 'wave', label: 'Zvlnění', type: 'range', min: 0, max: 1, step: 0.01, def: 0.35, pct: true, group: 'Vlákna' },
    { key: 'core', label: 'Jádro tahu', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Vlákna' },
  ],
  frag: CANVAS_LINE_FRAG,
  draw(c, g, p, env) {
    const px = env.px;
    const core = p.core as number;
    if (core > 0.01) strokeAll(c, g, env, (env.common.thick as number) * px * 0.8, core);
    const flen = (p.flen as number) * px, dens = p.density as number, spread = p.spread as number, wave = p.wave as number;
    const fw = Math.max(0.45 * px, (env.common.thick as number) * px * 0.28);
    const step = Math.max(0.6 * px, (2.2 * px) / dens);
    const grad = (env.common.grad as number) > 0.001 && env.common.c1 !== env.common.c2;
    c.lineWidth = fw;
    c.lineCap = 'round';
    c.globalAlpha = 0.75;
    const tmp = new Float32Array(4);
    let batch = 0;
    if (!grad) { c.strokeStyle = env.colorAt(0); c.beginPath(); }
    for (let i = 0; i < g.paths.length; i++) {
      const L = visLen(g, i);
      if (L <= 0) continue;
      const rnd = mulberry(i * 104729 + (env.common.seed as number) * 13);
      const tot = g.cum[i][g.cum[i].length - 1] || 1;
      for (let s = rnd() * step; s < L; s += step * (0.5 + rnd())) {
        sampleAt(g.paths[i], g.cum[i], s, tmp);
        const [x, y, tx, ty] = tmp;
        const nx = -ty, ny = tx;
        const side = rnd() - 0.5;
        const ox = x + nx * side * spread * flen * 0.5, oy = y + ny * side * spread * flen * 0.5;
        const ang = Math.atan2(ty, tx) + (rnd() - 0.5) * spread * 2.2 + (rnd() < 0.5 ? Math.PI : 0);
        const len = flen * (0.35 + rnd() * 0.9);
        const ex = ox + Math.cos(ang) * len, ey = oy + Math.sin(ang) * len;
        const bend = (rnd() - 0.5) * wave * len * 0.9;
        const mx = (ox + ex) / 2 - Math.sin(ang) * bend, my = (oy + ey) / 2 + Math.cos(ang) * bend;
        if (grad) {
          c.strokeStyle = env.colorAt(g.u0[i] + (g.u1[i] - g.u0[i]) * (s / tot));
          c.beginPath(); c.moveTo(ox, oy); c.quadraticCurveTo(mx, my, ex, ey); c.stroke();
        } else {
          c.moveTo(ox, oy); c.quadraticCurveTo(mx, my, ex, ey);
          if (++batch > 4000) { c.stroke(); c.beginPath(); batch = 0; }
        }
      }
    }
    if (!grad) c.stroke();
    c.globalAlpha = 1;
  },
};

export const sketch: StyleDef = {
  id: 'sketch',
  label: 'Skica',
  params: [
    { key: 'passes', label: 'Průchody', type: 'range', min: 1, max: 8, step: 1, def: 4, group: 'Skica' },
    { key: 'jitter', label: 'Odchylka', type: 'range', min: 0, max: 12, step: 0.1, def: 2.4, unit: 'px', group: 'Skica' },
    { key: 'alpha', label: 'Krytí tahu', type: 'range', min: 0.05, max: 1, step: 0.01, def: 0.38, pct: true, group: 'Skica' },
    { key: 'over', label: 'Přetažení', type: 'range', min: 0, max: 30, step: 0.5, def: 6, unit: 'px', group: 'Skica' },
  ],
  frag: CANVAS_LINE_FRAG,
  draw(c, g, p, env) {
    const px = env.px, J = (p.jitter as number) * px, over = (p.over as number) * px;
    const n = p.passes as number, seed = env.common.seed as number;
    const w = Math.max(0.5 * px, (env.common.thick as number) * px * 0.55);
    for (let k = 0; k < n; k++) {
      const off = (i: number, j: number, x: number, y: number): [number, number] => {
        const s = g.cum[i][Math.min(j, g.cum[i].length - 1)] / (30 * px);
        return [x + (noise1(s + k * 31.7 + i * 3.1, seed) - 0.5) * 2 * J, y + (noise1(s + k * 17.3 + i * 5.9, seed + 9) - 0.5) * 2 * J];
      };
      strokeAll(c, g, env, w, p.alpha as number, off);
      // přetažení přes konce tahu (ruka nedotáhne přesně)
      if (over > 0) {
        c.globalAlpha = (p.alpha as number) * 0.8;
        c.lineWidth = w;
        c.strokeStyle = env.colorAt(0.5);
        c.beginPath();
        for (let i = 0; i < g.paths.length; i++) {
          if (g.vis[i] < 1) continue;
          const pp = g.paths[i], m = pp.length;
          if (m < 4) continue;
          const r = mulberry(i * 31 + k * 977 + seed);
          for (const [ax, ay, bx, by] of [[pp[2], pp[3], pp[0], pp[1]], [pp[m - 4], pp[m - 3], pp[m - 2], pp[m - 1]]]) {
            const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
            const e = over * (0.3 + r());
            c.moveTo(bx, by);
            c.lineTo(bx + (dx / l) * e + (r() - 0.5) * J, by + (dy / l) * e + (r() - 0.5) * J);
          }
        }
        c.stroke();
        c.globalAlpha = 1;
      }
    }
  },
};

export const dots: StyleDef = {
  id: 'dots',
  label: 'Tečky',
  params: [
    { key: 'gap', label: 'Rozestup', type: 'range', min: 1.5, max: 40, step: 0.5, def: 6, unit: 'px', group: 'Tečky' },
    { key: 'size', label: 'Velikost', type: 'range', min: 0.3, max: 12, step: 0.1, def: 1.8, unit: 'px', group: 'Tečky' },
    { key: 'rand', label: 'Náhodnost', type: 'range', min: 0, max: 1, step: 0.01, def: 0.35, pct: true, group: 'Tečky' },
    { key: 'shape', label: 'Tvar', type: 'choice', options: [{ v: 'round', label: 'Kruh' }, { v: 'square', label: 'Čtverec' }], def: 'round', group: 'Tečky' },
  ],
  frag: CANVAS_LINE_FRAG,
  draw(c, g, p, env) {
    const px = env.px, gap = (p.gap as number) * px, size = (p.size as number) * px, R = p.rand as number;
    const sq = p.shape === 'square';
    const tmp = new Float32Array(4);
    const grad = (env.common.grad as number) > 0.001 && env.common.c1 !== env.common.c2;
    c.fillStyle = env.colorAt(0);
    if (!grad) c.beginPath();
    for (let i = 0; i < g.paths.length; i++) {
      const L = visLen(g, i);
      if (L <= 0) continue;
      const rnd = mulberry(i * 6151 + (env.common.seed as number) * 7);
      const tot = g.cum[i][g.cum[i].length - 1] || 1;
      for (let s = 0; s <= L; s += gap * (1 + (rnd() - 0.5) * R)) {
        sampleAt(g.paths[i], g.cum[i], s, tmp);
        const x = tmp[0] + (rnd() - 0.5) * R * gap * 0.9, y = tmp[1] + (rnd() - 0.5) * R * gap * 0.9;
        const r = Math.max(0.3 * px, size * (1 + (rnd() - 0.5) * R * 1.4));
        if (grad) { c.fillStyle = env.colorAt(g.u0[i] + (g.u1[i] - g.u0[i]) * (s / tot)); c.beginPath(); }
        if (sq) c.rect(x - r, y - r, r * 2, r * 2);
        else { c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2); }
        if (grad) c.fill();
      }
    }
    if (!grad) c.fill();
  },
};

export const glow: StyleDef = {
  id: 'glow',
  label: 'Glow / neon',
  glow: true,
  params: [
    { key: 'glow', label: 'Záře', type: 'range', min: 0, max: 4, step: 0.01, def: 1.6, group: 'Neon' },
    { key: 'radius', label: 'Poloměr záře', type: 'range', min: 2, max: 60, step: 0.5, def: 16, unit: 'px', group: 'Neon' },
    { key: 'core', label: 'Bílé jádro', type: 'range', min: 0, max: 1, step: 0.01, def: 0.55, pct: true, group: 'Neon' },
    { key: 'flicker', label: 'Blikání', type: 'range', min: 0, max: 1, step: 0.01, def: 0.15, pct: true, group: 'Neon' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 q = warpP(p);
  vec4 c = texture(u_lineTex, q/u_res);
  vec4 g = texture(u_glowTex, q/u_res);
  float fl = 1. - u_flicker * .35 * (step(.93, hash12(vec2(floor(u_time*14.), 3.))) + .3*sin(u_time*31.)*.5);
  vec3 core = mix(c.rgb, vec3(c.a), u_core*.85);
  vec3 col = core + g.rgb * u_glow * 1.6 * fl;
  // záře je skoro aditivní světlo: nízké krytí, vysoká barva (plochu pod ní nepřekryje)
  float a = clamp(c.a + luma(g.rgb) * u_glow * .3 * fl, 0., 1.);
  return vec4(col, a);
}`,
  draw(c, g, _p, env) {
    strokeAll(c, g, env, (env.common.thick as number) * env.px);
  },
};

export const LINE_STYLES: StyleDef[] = [original, smooth, fuzzy, sketch, dots, glow];
