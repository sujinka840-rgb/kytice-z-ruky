// PLOCHA – styly nad distančním polem plochy. GLSL vrací premultiplied barvu.
import type { StyleDef } from '../types';

export const DITHER_ALGOS = [
  { v: 'bayer2', label: 'Bayer 2' },
  { v: 'bayer4', label: 'Bayer 4' },
  { v: 'bayer8', label: 'Bayer 8' },
  { v: 'fs', label: 'Floyd–St.' },
  { v: 'atkinson', label: 'Atkinson' },
];

export const dither: StyleDef = {
  id: 'dither',
  label: 'Dither',
  aux: 'dither',
  params: [
    { key: 'algo', label: 'Algoritmus', type: 'choice', options: DITHER_ALGOS, def: 'bayer4', group: 'Dither' },
    { key: 'pixel', label: 'Velikost pixelu', type: 'range', min: 1, max: 24, step: 1, def: 5, unit: 'px', group: 'Dither' },
    { key: 'tones', label: 'Tóny', type: 'range', min: 2, max: 4, step: 1, def: 2, group: 'Dither' },
    { key: 'thr', label: 'Práh', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Dither' },
    { key: 'grad', label: 'Gradient od okraje', type: 'range', min: 0, max: 1, step: 0.01, def: 0.7, pct: true, group: 'Dither' },
    { key: 'noise', label: 'Šum', type: 'range', min: 0, max: 1, step: 0.01, def: 0.25, pct: true, group: 'Dither' },
  ],
  frag: `
float bayer2(vec2 a){ a = floor(a); return fract(a.x/2. + a.y*a.y*.75); }
float bayer4(vec2 a){ return bayer2(.5*a)*.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(.5*a)*.25 + bayer2(a); }
float ditherTone(vec2 cc){
  float cov = areaCov(cc);
  float depth = areaDepth(cc);
  float t = cov * mix(1., .12 + .88*smoothstep(0., 1., depth), u_grad);
  t += (fbm(cc/(70.*u_px) + u_seed) - .5) * u_noise * cov;
  return t;
}
vec4 style(vec2 p){
  float cell = max(1., floor(u_pixel*u_px + .5));
  vec2 q = warpP(p);
  vec2 id = floor(q/cell);
  vec2 cc = (id + .5)*cell;
  float L = u_tones - 1.;
  float level;
  if(u_algo >= 3){
    level = floor(texture(u_aux, (id + .5)/u_auxSize).r * L + .5);
  } else {
    float t = ditherTone(cc);
    if(t <= .002) return vec4(0.);
    float b = u_algo == 0 ? bayer2(id) : (u_algo == 1 ? bayer4(id) : bayer8(id));
    level = clamp(floor((t + (.5 - u_thr)*.8) * L + b), 0., L);
  }
  if(level < .5) return vec4(0.);
  vec3 col = u_c1;
  if(L > 1.5){
    if(L < 2.5) col = level > 1.5 ? u_c1 : u_c2;
    else col = level > 2.5 ? u_c1 : (level > 1.5 ? u_c2 : u_c3);
  }
  return vec4(col, 1.);
}`,
};

export const halftone: StyleDef = {
  id: 'halftone',
  label: 'Halftone',
  params: [
    { key: 'shape', label: 'Tvar bodu', type: 'choice', options: [{ v: 'round', label: 'Kruh' }, { v: 'square', label: 'Čtverec' }, { v: 'lines', label: 'Linky' }], def: 'round', group: 'Rastr' },
    { key: 'grid', label: 'Rastr', type: 'range', min: 3, max: 40, step: 0.5, def: 8, unit: 'px', group: 'Rastr' },
    { key: 'angle', label: 'Úhel', type: 'range', min: 0, max: 90, step: 1, def: 45, unit: '°', group: 'Rastr' },
    { key: 'dot', label: 'Velikost bodu', type: 'range', min: 0.2, max: 1.6, step: 0.01, def: 1, pct: true, group: 'Rastr' },
    { key: 'grad', label: 'Gradient od okraje', type: 'range', min: 0, max: 1, step: 0.01, def: 0.55, pct: true, group: 'Rastr' },
    { key: 'under', label: 'Podtisk (barva 2)', type: 'range', min: 0, max: 1, step: 0.01, def: 0, pct: true, group: 'Rastr' },
    { key: 'misreg', label: 'Nepřesnost tisku', type: 'range', min: 0, max: 1, step: 0.01, def: 0.2, pct: true, group: 'Rastr' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 q = warpP(p);
  float a = radians(u_angle);
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  float cell = u_grid*u_px;
  vec2 r = R*q;
  vec2 id = floor(r/cell);
  vec2 f = r - (id + .5)*cell;
  vec2 cc = transpose(R)*((id + .5)*cell);
  float cov = areaCov(cc);
  float depth = areaDepth(cc);
  float t = cov * mix(1., .2 + .8*depth, u_grad);
  t *= 1. + (hash12(id + u_seed) - .5) * u_misreg * .6;
  t += (fbm(cc/(90.*u_px) + u_seed) - .5) * u_misreg * .25 * cov;
  t = clamp(t, 0., 1.);
  float d;
  if(u_shape == 0) d = length(f)/(cell*.5);
  else if(u_shape == 1) d = max(abs(f.x), abs(f.y))/(cell*.5);
  else d = abs(f.y)/(cell*.5);
  float rad = (u_shape == 2 ? t : (u_shape == 1 ? sqrt(t)*.9 : sqrt(t)*1.13)) * u_dot;
  float aa = 1.4/(cell*.5);
  float m = (1. - smoothstep(rad - aa, rad + aa, d)) * step(.01, t);
  vec4 dots = vec4(u_c1, 1.) * m;
  float und = areaCov(q) * u_under;
  vec4 base = vec4(u_c2, 1.) * und;
  return dots + base*(1. - dots.a);
}`,
};

export const ascii: StyleDef = {
  id: 'ascii',
  label: 'ASCII',
  aux: 'ascii',
  params: [
    { key: 'cell', label: 'Velikost buňky', type: 'range', min: 5, max: 48, step: 0.5, def: 13, unit: 'px', group: 'Znaky' },
    { key: 'mode', label: 'Režim', type: 'choice', options: [{ v: 'density', label: 'Hustota' }, { v: 'text', label: 'Text přání' }, { v: 'chars', label: 'Text sady' }], def: 'density', group: 'Znaky', noVary: true },
    { key: 'chars', label: 'Znaková sada', type: 'text', def: ' .:-=+*#%@', group: 'Znaky', maxLength: 64 },
    { key: 'font', label: 'Font', type: 'choice', options: [{ v: 'plex', label: 'Plex Mono' }, { v: 'vt', label: 'VT323' }, { v: 'silk', label: 'Silkscreen' }], def: 'plex', group: 'Znaky', noVary: true },
    { key: 'grad', label: 'Gradient od okraje', type: 'range', min: 0, max: 1, step: 0.01, def: 0.6, pct: true, group: 'Znaky' },
    { key: 'cmix', label: 'Barva podle hloubky', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Znaky' },
    { key: 'flick', label: 'Přeskakování', type: 'range', min: 0, max: 1, step: 0.01, def: 0.1, pct: true, group: 'Znaky' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 q = warpP(p);
  vec2 cs = vec2(u_cell*.6, u_cell)*u_px;
  vec2 id = floor(q/cs);
  vec2 f = fract(q/cs);
  vec2 cc = (id + .5)*cs;
  float cov = areaCov(cc);
  if(cov < .03) return vec4(0.);
  float depth = areaDepth(cc);
  float t = cov * mix(1., .18 + .82*depth, u_grad);
  float n = max(1., u_nChars);
  float idx;
  if(u_mode == 0){
    idx = floor(clamp(t, 0., .999) * n);
    if(hash12(id + floor(u_time*6.)) < u_flick*.12) idx = floor(hash12(id*1.7 + floor(u_time*6.)) * n);
  } else {
    if(t < .22) return vec4(0.);
    float cols = floor(u_res.x/cs.x);
    idx = mod(id.x + id.y*cols, n);
    if(hash12(id + floor(u_time*5.)) < u_flick*.06) idx = floor(hash12(id*3.1 + floor(u_time*5.)) * n);
  }
  vec2 uv = vec2((idx + clamp(f.x, .02, .98))/n, f.y);
  float a = texture(u_aux, uv).a;
  vec3 col = mix(u_c1, u_c2, clamp(depth*u_cmix*1.6, 0., 1.));
  a *= smoothstep(0., .12, t);
  return vec4(col*a, a);
}`,
};

export const pixel: StyleDef = {
  id: 'pixel',
  label: 'Pixel bloky',
  params: [
    { key: 'block', label: 'Velikost bloku', type: 'range', min: 6, max: 90, step: 1, def: 30, unit: 'px', group: 'Bloky' },
    { key: 'psoft', label: 'Měkkost', type: 'range', min: 0, max: 1, step: 0.01, def: 0.65, pct: true, group: 'Bloky' },
    { key: 'shift', label: 'Posun barvy', type: 'range', min: 0, max: 1, step: 0.01, def: 0.35, pct: true, group: 'Bloky' },
    { key: 'thr', label: 'Práh zaplnění', type: 'range', min: 0.02, max: 0.95, step: 0.01, def: 0.3, pct: true, group: 'Bloky' },
    { key: 'grad', label: 'Gradient od okraje', type: 'range', min: 0, max: 1, step: 0.01, def: 0.6, pct: true, group: 'Bloky' },
    { key: 'gap', label: 'Mezera', type: 'range', min: 0, max: 0.4, step: 0.01, def: 0, pct: true, group: 'Bloky' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 q = warpP(p);
  float cell = u_block*u_px;
  vec2 id = floor(q/cell);
  vec2 f = fract(q/cell);
  vec2 cc = (id + .5)*cell;
  float cov = (areaCov(cc)*2. + areaCov(cc + vec2(.3,.3)*cell) + areaCov(cc + vec2(-.3,.3)*cell)
             + areaCov(cc + vec2(.3,-.3)*cell) + areaCov(cc - vec2(.3,.3)*cell)) / 6.;
  if(cov < u_thr) return vec4(0.);
  float depth = areaDepth(cc);
  float h = hash12(id + u_seed*13.1);
  float t = clamp(mix(.45, depth, u_grad) + (h - .5)*u_shift*1.2, 0., 1.);
  float gy = mix(step(.5, f.y), smoothstep(0., 1., f.y), u_psoft);
  vec3 col = mix(pal3(t - .2*u_psoft), pal3(t + .22*u_psoft), gy);
  vec2 e = min(f, 1. - f);
  float edge = min(e.x, e.y);
  float a = mix(1., smoothstep(0., .5, edge*2.2), u_psoft*.75);
  a *= step(u_gap*.5, edge);
  a *= smoothstep(u_thr, u_thr + .15, cov);
  return vec4(col*a, a);
}`,
};

export const blur: StyleDef = {
  id: 'blur',
  label: 'Rozpitá barva',
  params: [
    { key: 'blur', label: 'Rozpití okraje', type: 'range', min: 2, max: 80, step: 0.5, def: 26, unit: 'px', group: 'Akvarel' },
    { key: 'edge', label: 'Okraj pigmentu', type: 'range', min: 0, max: 1, step: 0.01, def: 0.55, pct: true, group: 'Akvarel' },
    { key: 'wgrain', label: 'Zrno', type: 'range', min: 0, max: 1, step: 0.01, def: 0.4, pct: true, group: 'Akvarel' },
    { key: 'wobble', label: 'Roztečení', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Akvarel' },
    { key: 'cmix', label: 'Míchání barev', type: 'range', min: 0, max: 1, step: 0.01, def: 0.65, pct: true, group: 'Akvarel' },
    { key: 'shift', label: 'Posun (ofset)', type: 'range', min: 0, max: 40, step: 0.5, def: 8, unit: 'px', group: 'Akvarel' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 q = warpP(p) - vec2(-.6, .8)*u_shift*u_px;
  float s = 120.*u_px;
  vec2 w = (vec2(fbm(q/s + u_seed), fbm(q/s + u_seed + 5.2)) - .5) * u_wobble * 46. * u_px;
  float d = sdAreaX(q + w) + u_expand*u_px;
  float B = u_blur*u_px;
  float a = smoothstep(-B, B*.3, d) * bloomMask(q);
  float rim = exp(-pow((d + B*.15)/(B*.22 + 2.*u_px), 2.)) * u_edge;
  float n = fbm(q/(260.*u_px) + u_seed*3.);
  float n2 = fbm(q/(70.*u_px) - u_seed);
  vec3 col = mix(u_c1, mix(u_c2, u_c3, smoothstep(.45, .75, n)), smoothstep(.25, .6, n)*u_cmix);
  col = mix(col, col*col*.85, rim*.8);
  float g = hash12(floor(q/(1.3*u_px)) + u_seed);
  a *= mix(1., .55 + .7*n2, u_wgrain) * (1. - u_wgrain*.35*g);
  a = clamp(a*(.82 + rim*.5), 0., 1.);
  return vec4(col*a, a);
}`,
};

export const none: StyleDef = {
  id: 'none',
  label: 'Žádná',
  params: [],
  frag: `vec4 style(vec2 p){ return vec4(0.); }`,
};

export const AREA_STYLES: StyleDef[] = [dither, halftone, ascii, pixel, blur, none];
