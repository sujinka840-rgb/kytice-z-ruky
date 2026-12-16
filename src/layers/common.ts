import type { ParamDef } from '../schema';

export const LINE_COMMON: ParamDef[] = [
  { key: 'thick', label: 'Tloušťka', type: 'range', min: 0.5, max: 16, step: 0.1, def: 2.6, unit: 'px', group: 'Společné' },
  { key: 'smooth', label: 'Vyhlazení', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, pct: true, group: 'Společné' },
  { key: 'rough', label: 'Roughness', type: 'range', min: 0, max: 1, step: 0.01, def: 0, pct: true, group: 'Společné' },
  { key: 'c1', label: 'Barva', type: 'color', def: '#ffffff', group: 'Barva' },
  { key: 'c2', label: 'Barva 2', type: 'color', def: '#ffffff', group: 'Barva' },
  { key: 'grad', label: 'Gradient podél délky', type: 'range', min: 0, max: 1, step: 0.01, def: 0, pct: true, group: 'Barva' },
  { key: 'seed', label: 'Seed', type: 'seed', def: 7, group: 'Barva' },
  { key: 'lblur', label: 'Rozmazání vrstvy', type: 'range', min: 0, max: 400, step: 1, def: 0, unit: 'px', group: 'Rozmazání', noVary: true },
];

export const AREA_COMMON: ParamDef[] = [
  { key: 'closing', label: 'Uzavření', type: 'range', min: 0, max: 60, step: 1, def: 16, unit: 'px', group: 'Tvar plochy', noVary: true },
  { key: 'expand', label: 'Rozšíření', type: 'range', min: -20, max: 40, step: 0.5, def: 0, unit: 'px', group: 'Tvar plochy' },
  { key: 'soft', label: 'Měkkost okraje', type: 'range', min: 0, max: 40, step: 0.5, def: 1.5, unit: 'px', group: 'Tvar plochy' },
  { key: 'c1', label: 'Barva 1', type: 'color', def: '#5a0e25', group: 'Barvy' },
  { key: 'c2', label: 'Barva 2', type: 'color', def: '#c23a52', group: 'Barvy' },
  { key: 'c3', label: 'Barva 3', type: 'color', def: '#f2b8a0', group: 'Barvy' },
  { key: 'seed', label: 'Seed', type: 'seed', def: 3, group: 'Barvy' },
  { key: 'lblur', label: 'Rozmazání vrstvy', type: 'range', min: 0, max: 400, step: 1, def: 0, unit: 'px', group: 'Rozmazání', noVary: true },
];

export const BG_COMMON: ParamDef[] = [
  { key: 'c1', label: 'Barva 1', type: 'color', def: '#050506', group: 'Barvy' },
  { key: 'c2', label: 'Barva 2', type: 'color', def: '#2a2a2e', group: 'Barvy' },
  { key: 'grain', label: 'Zrno', type: 'range', min: 0, max: 1, step: 0.01, def: 0.15, pct: true, group: 'Barvy' },
  { key: 'vignette', label: 'Vinětace', type: 'range', min: 0, max: 1, step: 0.01, def: 0.2, pct: true, group: 'Barvy' },
  { key: 'seed', label: 'Seed', type: 'seed', def: 11, group: 'Barvy' },
  { key: 'lblur', label: 'Rozmazání vrstvy', type: 'range', min: 0, max: 400, step: 1, def: 0, unit: 'px', group: 'Rozmazání', noVary: true },
];

/** GLSL helpery pro plochu (používají společné uniformy u_expand, u_soft). */
export const AREA_GLSL = `
float areaCov(vec2 p){
  float d = sdArea(p) + u_expand*u_px;
  float s = u_soft*u_px + .75;
  return smoothstep(-s, s, d) * bloomMask(p);
}
float areaDepth(vec2 p){
  return clamp((sdArea(p) + u_expand*u_px) / max(1., u_RA), 0., 1.);
}
vec3 pal3(float t){
  t = clamp(t, 0., 1.);
  return t < .5 ? mix(u_c1, u_c2, t*2.) : mix(u_c2, u_c3, t*2.-1.);
}
`;
