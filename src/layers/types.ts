import type { ParamDef, Params } from '../schema';

/** Geometrie tahů připravená pro kreslení v px výstupu. */
export interface LineGeom {
  /** tahy v px výstupu, už vyhlazené a s roughness */
  paths: Float32Array[];
  /** kumulativní délky bodů každého tahu */
  cum: Float32Array[];
  /** začátek každého tahu v globální délce 0..1 (pro barvu podél délky) */
  u0: number[];
  u1: number[];
  /** kolik z každého tahu je vidět (animace kreslení), 0..1 */
  vis: number[];
}

export interface DrawEnv {
  /** násobek px (1 = základní rozlišení 1080 na šířku) */
  px: number;
  /** společné parametry linky */
  common: Params;
  /** barva podél délky u ∈ 0..1 */
  colorAt: (u: number) => string;
  rnd: () => number;
  time: number;
}

export interface StyleDef {
  id: string;
  label: string;
  params: ParamDef[];
  /**
   * GLSL tělo: musí definovat `vec4 style(vec2 p)` (p = px výstupu, y dolů),
   * vrací PREMULTIPLIED barvu. Uniformy parametrů jsou deklarované automaticky.
   */
  frag: string;
  /** linky: kreslení do Canvas2D (výsledek jde do shaderu jako u_lineTex) */
  draw?: (c: CanvasRenderingContext2D, g: LineGeom, p: Params, env: DrawEnv) => void;
  /** linka potřebuje rozmazanou kopii (glow) */
  glow?: boolean;
  /** pomocná textura připravená na CPU */
  aux?: 'dither' | 'ascii';
}

export interface FxDef {
  id: string;
  label: string;
  params: ParamDef[];
  /** GLSL: `vec4 fx(vec2 uv)`; zdroj je u_src (premultiplied) */
  frag: string;
  /** speciální vícepásmový efekt (bloom) */
  special?: 'bloom';
}

export type LayerKind = 'line' | 'area' | 'bg';
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'add';
export const BLENDS: { v: BlendMode; label: string }[] = [
  { v: 'normal', label: 'Normál' },
  { v: 'multiply', label: 'Násobit' },
  { v: 'screen', label: 'Závoj' },
  { v: 'add', label: 'Přičíst' },
];
