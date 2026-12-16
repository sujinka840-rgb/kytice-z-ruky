// Globální efekty nad vším. Pořadí v poli = pořadí aplikace.
import type { FxDef } from '../types';

export const pixelsort: FxDef = {
  id: 'pixelsort', label: 'Pixel-sort smear',
  params: [
    { key: 'dir', label: 'Směr', type: 'choice', options: [{ v: 'down', label: 'Dolů' }, { v: 'up', label: 'Nahoru' }, { v: 'right', label: 'Vpravo' }, { v: 'left', label: 'Vlevo' }], def: 'down' },
    { key: 'thr', label: 'Práh jasu', type: 'range', min: 0, max: 1, step: 0.01, def: 0.45, pct: true },
    { key: 'len', label: 'Délka', type: 'range', min: 10, max: 600, step: 1, def: 160, unit: 'px' },
    { key: 'rnd', label: 'Nepravidelnost', type: 'range', min: 0, max: 1, step: 0.01, def: 0.7, pct: true },
  ],
  frag: `
uniform int u_dir; uniform float u_thr; uniform float u_len; uniform float u_rnd;
vec4 fx(vec2 uv){
  vec4 c = texture(u_src, uv);
  vec2 d = u_dir == 0 ? vec2(0., 1.) : u_dir == 1 ? vec2(0., -1.) : u_dir == 2 ? vec2(1., 0.) : vec2(-1., 0.);
  // y dolů v uv textury -> dolů = +y
  vec2 px = uv*u_res;
  float lane = (abs(d.y) > .5) ? floor(px.x/(2.*u_px)) : floor(px.y/(2.*u_px));
  float L = u_len*u_px * mix(1., .15 + 1.3*hash12(vec2(lane, 7.)), u_rnd);
  vec2 stepUv = -d * (L/24.) / u_res;
  float bl = luma(c.rgb);
  vec4 best = c; float bw = 0.;
  for(int i = 1; i <= 24; i++){
    vec4 s = texture(u_src, uv + stepUv*float(i));
    float l = luma(s.rgb);
    float fall = 1. - float(i)/25.;
    float w = step(u_thr, l) * fall * step(bl + .02, l);
    if(w > bw){ bw = w; best = s; }
  }
  return mix(c, best, bw);
}`,
};

export const chroma: FxDef = {
  id: 'chroma', label: 'Chromatická aberace',
  params: [
    { key: 'amount', label: 'Posun R/B', type: 'range', min: 0, max: 24, step: 0.1, def: 4, unit: 'px' },
    { key: 'radial', label: 'Od středu', type: 'bool', def: true },
  ],
  frag: `
uniform float u_amount; uniform float u_radial;
vec4 fx(vec2 uv){
  vec2 dir = u_radial > .5 ? (uv - .5) * 2. : vec2(1., 0.);
  vec2 o = dir * u_amount*u_px / u_res;
  vec4 c = texture(u_src, uv);
  vec4 r = texture(u_src, uv + o);
  vec4 b = texture(u_src, uv - o);
  return vec4(r.r, c.g, b.b, max(c.a, max(r.a, b.a)));
}`,
};

export const bloom: FxDef = {
  id: 'bloom', label: 'Bloom', special: 'bloom',
  params: [
    { key: 'thr', label: 'Práh', type: 'range', min: 0, max: 1, step: 0.01, def: 0.55, pct: true },
    { key: 'intensity', label: 'Intenzita', type: 'range', min: 0, max: 3, step: 0.01, def: 0.9 },
    { key: 'radius', label: 'Poloměr', type: 'range', min: 2, max: 80, step: 0.5, def: 22, unit: 'px' },
  ],
  frag: `
uniform float u_intensity;
vec4 fx(vec2 uv){
  vec4 c = texture(u_src, uv);
  vec4 b = texture(u_blurTex, uv);
  vec3 col = c.rgb + b.rgb*u_intensity;
  return vec4(col, max(c.a, clamp(luma(b.rgb)*u_intensity, 0., 1.)));
}`,
};

export const crt: FxDef = {
  id: 'crt', label: 'CRT',
  params: [
    { key: 'curve', label: 'Zakřivení', type: 'range', min: 0, max: 1, step: 0.01, def: 0.3, pct: true },
    { key: 'scan', label: 'Scanlines', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true },
    { key: 'mask', label: 'RGB maska', type: 'range', min: 0, max: 1, step: 0.01, def: 0.25, pct: true },
    { key: 'vig', label: 'Vinětace', type: 'range', min: 0, max: 1, step: 0.01, def: 0.45, pct: true },
  ],
  frag: `
uniform float u_curve; uniform float u_scan; uniform float u_mask; uniform float u_vig;
vec4 fx(vec2 uv){
  vec2 c = uv*2. - 1.;
  c *= 1. + u_curve*.12*vec2(c.y*c.y, c.x*c.x);
  vec2 q = c*.5 + .5;
  if(q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) return vec4(0., 0., 0., 1.);
  vec4 col = texture(u_src, q);
  vec2 px = q*u_res;
  float sl = .5 + .5*cos(px.y/(1.5*u_px)*3.14159);
  col.rgb *= 1. - u_scan*.45*(1. - sl);
  float m = mod(floor(px.x/max(1., u_px)), 3.);
  vec3 msk = m < 1. ? vec3(1., .7, .7) : m < 2. ? vec3(.7, 1., .7) : vec3(.7, .7, 1.);
  col.rgb *= mix(vec3(1.), msk, u_mask);
  float v = dot(c, c);
  col.rgb *= 1. - u_vig*smoothstep(.3, 2., v);
  col.rgb *= 1. + u_scan*.12;
  return col;
}`,
};

export const negative: FxDef = {
  id: 'negative', label: 'Negativ',
  params: [
    { key: 'mixn', label: 'Síla', type: 'range', min: 0, max: 1, step: 0.01, def: 1, pct: true },
  ],
  frag: `
uniform float u_mixn;
vec4 fx(vec2 uv){
  vec4 c = texture(u_src, uv);
  vec3 s = c.a > 1e-4 ? c.rgb/c.a : vec3(0.);
  vec3 n = 1. - s;
  return vec4(mix(s, n, u_mixn)*c.a, c.a);
}`,
};

export const grain: FxDef = {
  id: 'grain', label: 'Grain',
  params: [
    { key: 'amount', label: 'Množství', type: 'range', min: 0, max: 1, step: 0.01, def: 0.3, pct: true },
    { key: 'size', label: 'Velikost', type: 'range', min: 0.5, max: 5, step: 0.1, def: 1.2, unit: 'px' },
    { key: 'anim', label: 'Živé zrno', type: 'bool', def: true },
  ],
  frag: `
uniform float u_amount; uniform float u_size; uniform float u_anim;
vec4 fx(vec2 uv){
  vec4 c = texture(u_src, uv);
  vec2 cell = floor(uv*u_res/(u_size*u_px));
  float t = u_anim > .5 ? floor(u_time*18.) : 0.;
  float n = hash12(cell + t*vec2(17.13, 31.7)) - .5;
  float l = luma(c.rgb);
  c.rgb += n * u_amount * .32 * (1. - .5*l) * max(c.a, .0);
  return vec4(clamp(c.rgb, 0., 1.), c.a);
}`,
};

export const fractal: FxDef = {
  id: 'fractal', label: 'Fractal noise deformace',
  params: [
    { key: 'amount', label: 'Síla deformace', type: 'range', min: 0, max: 160, step: 0.5, def: 22, unit: 'px' },
    { key: 'scale', label: 'Velikost šumu', type: 'range', min: 20, max: 1200, step: 1, def: 260, unit: 'px' },
    { key: 'oct', label: 'Složitost', type: 'range', min: 1, max: 8, step: 1, def: 5 },
    { key: 'warp', label: 'Vír (turbulence)', type: 'range', min: 0, max: 1, step: 0.01, def: 0.35, pct: true },
    { key: 'speed', label: 'Rychlost evoluce', type: 'range', min: 0, max: 3, step: 0.01, def: 0.4 },
    { key: 'dir', label: 'Směr', type: 'choice', options: [{ v: 'all', label: 'Všude' }, { v: 'h', label: 'Vodorovně' }, { v: 'v', label: 'Svisle' }], def: 'all' },
    { key: 'show', label: 'Viditelný šum', type: 'range', min: 0, max: 1, step: 0.01, def: 0, pct: true },
    { key: 'seed', label: 'Seed', type: 'seed', def: 5 },
  ],
  frag: `
uniform float u_amount; uniform float u_scale; uniform float u_oct; uniform float u_warp;
uniform float u_speed; uniform int u_dir; uniform float u_show; uniform float u_seed;
// fbm s volitelným počtem oktáv; každá oktáva se posouvá jinak → „evoluce“ jako ve Fractal Noise
float fn(vec2 p, float t){
  float a = .5, s = 0., n = 0.;
  mat2 R = mat2(1.6, 1.2, -1.2, 1.6);
  for(int i = 0; i < 8; i++){
    if(float(i) >= u_oct) break;
    float fi = float(i);
    s += a*vnoise(p + t*vec2(.31 + .07*fi, -.23 + .11*fi));
    n += a;
    p = R*p + 17.1; a *= .5;
  }
  return s/n;
}
vec4 fx(vec2 uv){
  vec2 p = uv*u_res/(u_scale*u_px) + u_seed*7.31;
  float t = u_time*u_speed;
  vec2 q = vec2(fn(p, t), fn(p + vec2(5.2, 1.3), t)) - .5;
  if(u_warp > .001){
    vec2 r = vec2(fn(p + 4.*q + vec2(1.7, 9.2), t*1.3), fn(p + 4.*q + vec2(8.3, 2.8), t*1.3)) - .5;
    q = mix(q, r, u_warp);
  }
  vec2 d = q*4.;
  if(u_dir == 1) d.y = 0.; else if(u_dir == 2) d.x = 0.;
  vec4 c = texture(u_src, uv + d*u_amount*u_px/u_res);
  if(u_show > .001){
    float v = fn(p*1.7 + q*2. + 3.3, t);
    c.rgb = clamp(c.rgb*(1. + (v - .5)*2.4*u_show), 0., 1.);
  }
  return c;
}`,
};

export const FX_LIST: FxDef[] = [fractal, pixelsort, chroma, bloom, crt, negative, grain];
