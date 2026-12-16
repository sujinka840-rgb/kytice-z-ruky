// PODKLAD
import type { StyleDef } from '../types';

export const solid: StyleDef = {
  id: 'solid', label: 'Plná barva', params: [],
  frag: `vec4 style(vec2 p){ return vec4(u_c1, 1.); }`,
};

export const paper: StyleDef = {
  id: 'paper', label: 'Papír',
  params: [
    { key: 'fibers', label: 'Vlákna', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Papír' },
    { key: 'mottle', label: 'Skvrnitost', type: 'range', min: 0, max: 1, step: 0.01, def: 0.4, pct: true, group: 'Papír' },
  ],
  frag: `
vec4 style(vec2 p){
  float m = fbm(p/(260.*u_px) + u_seed);
  vec3 c = u_c1 * (1. - u_mottle*.07*(m - .5)*2.);
  float f1 = vnoise(vec2(p.x/(1.6*u_px), p.y/(38.*u_px)) + u_seed*7.);
  float f2 = vnoise(vec2(p.y/(1.8*u_px), p.x/(44.*u_px)) - u_seed*3.);
  float fib = smoothstep(.78, .98, max(f1, f2*.95));
  c = mix(c, mix(u_c1, u_c2, .5), fib*u_fibers*.55);
  float tooth = vnoise(p/(2.2*u_px)) - .5;
  c += tooth*.035*u_fibers;
  return vec4(c, 1.);
}`,
};

export const gradient: StyleDef = {
  id: 'gradient', label: 'Gradient',
  params: [
    { key: 'angle', label: 'Úhel', type: 'range', min: 0, max: 360, step: 1, def: 160, unit: '°', group: 'Gradient' },
    { key: 'radial', label: 'Kruhový', type: 'bool', def: false, group: 'Gradient' },
    { key: 'spread', label: 'Rozsah', type: 'range', min: 0.2, max: 2, step: 0.01, def: 1, pct: true, group: 'Gradient' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 uv = p/u_res - .5;
  uv.y *= u_res.y/u_res.x;
  float t;
  if(u_radial > .5) t = length(uv)/(.75*u_spread);
  else { float a = radians(u_angle); t = dot(uv, vec2(cos(a), sin(a)))/u_spread + .5; }
  t = clamp(t + (hash12(p) - .5)/255.*2., 0., 1.);
  return vec4(mix(u_c1, u_c2, smoothstep(0., 1., t)), 1.);
}`,
};

export const crossgrid: StyleDef = {
  id: 'crossgrid', label: 'Mřížka křížků',
  params: [
    { key: 'spacing', label: 'Rozestup', type: 'range', min: 10, max: 160, step: 1, def: 54, unit: 'px', group: 'Mřížka' },
    { key: 'size', label: 'Velikost křížku', type: 'range', min: 2, max: 30, step: 0.5, def: 7, unit: 'px', group: 'Mřížka' },
    { key: 'lw', label: 'Tloušťka', type: 'range', min: 0.5, max: 4, step: 0.1, def: 1.2, unit: 'px', group: 'Mřížka' },
    { key: 'dots', label: 'Tečky mezi', type: 'range', min: 0, max: 1, step: 0.01, def: 0, pct: true, group: 'Mřížka' },
  ],
  frag: `
vec4 style(vec2 p){
  float sp = u_spacing*u_px;
  vec2 c = p - u_res*.5;
  vec2 f = mod(c + sp*.5, sp) - sp*.5;
  float s = u_size*u_px, w = u_lw*u_px*.5;
  float cr = max(step(abs(f.x), w)*step(abs(f.y), s), step(abs(f.y), w)*step(abs(f.x), s));
  vec2 g = mod(c, sp*.5) - sp*.25;
  float dt = (1. - smoothstep(w*.9, w*1.6, length(g))) * u_dots * (1. - cr);
  return vec4(mix(u_c1, u_c2, max(cr, dt)), 1.);
}`,
};

export const cyanotype: StyleDef = {
  id: 'cyanotype', label: 'Kyanotypie',
  params: [
    { key: 'expo', label: 'Expozice', type: 'range', min: 0, max: 1, step: 0.01, def: 0.45, pct: true, group: 'Kyanotypie' },
    { key: 'brush', label: 'Okraj štětce', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Kyanotypie' },
  ],
  frag: `
vec4 style(vec2 p){
  vec2 uv = p/u_res;
  float m = fbm(p/(320.*u_px) + u_seed);
  float m2 = fbm(p/(60.*u_px) - u_seed*2.);
  // nerovnoměrná expozice: světlejší skvrny a mapování světel
  vec3 deep = u_c1 * (1. - u_expo*.35*(m - .3));
  vec3 c = mix(deep, mix(u_c1, u_c2, .35), smoothstep(.55, .9, m)*u_expo*.6);
  c *= .92 + .16*m2;
  // okraj natření štětcem: papír prosvítá u okrajů
  vec2 e = min(uv, 1. - uv) * vec2(u_res.x/u_res.y, 1.);
  float edge = min(e.x, e.y);
  float br = fbm(vec2(p.x/(14.*u_px), p.y/(240.*u_px)) + u_seed) * .06 + fbm(vec2(p.y/(14.*u_px), p.x/(240.*u_px)) - u_seed) * .06;
  float k = smoothstep(.0, .045 + br, edge - .012) ;
  c = mix(u_c2, c, mix(1., k, u_brush));
  return vec4(c, 1.);
}`,
};

export const BG_STYLES: StyleDef[] = [solid, paper, gradient, crossgrid, cyanotype];
