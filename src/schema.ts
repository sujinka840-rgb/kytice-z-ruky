// Schéma parametrů. Panel se generuje z něj, shadery dostávají uniformy automaticky
// (range/seed -> float u_<key>, choice -> int u_<key>, color -> vec3 u_<key>, bool -> float u_<key>).

export type Unit = '' | '%' | 'px' | '°' | 's' | 'ms' | '×';

interface Base {
  key: string;
  label: string;
  group?: string;
  /** volitelné: zobrazit jen když platí */
  when?: (p: Params) => boolean;
  /** nezahrnovat do náhodné variace */
  noVary?: boolean;
}
export interface RangeDef extends Base { type: 'range'; min: number; max: number; step: number; def: number; unit?: Unit; /** zobrazit v % rozsahu */ pct?: boolean }
export interface ChoiceDef extends Base { type: 'choice'; options: { v: string; label: string }[]; def: string }
export interface ColorDef extends Base { type: 'color'; def: string }
export interface BoolDef extends Base { type: 'bool'; def: boolean }
export interface TextDef extends Base { type: 'text'; def: string; multiline?: boolean; maxLength?: number }
export interface SeedDef extends Base { type: 'seed'; def: number }

export type ParamDef = RangeDef | ChoiceDef | ColorDef | BoolDef | TextDef | SeedDef;
export type Params = Record<string, number | string | boolean>;

export function defaults(defs: ParamDef[]): Params {
  const o: Params = {};
  for (const d of defs) o[d.key] = d.def;
  return o;
}

/** doplní chybějící klíče defaulty, ořízne rozsahy */
export function sanitize(defs: ParamDef[], p: Params | undefined): Params {
  const o: Params = {};
  for (const d of defs) {
    const v = p?.[d.key];
    switch (d.type) {
      case 'range': {
        const n = typeof v === 'number' && isFinite(v) ? v : d.def;
        o[d.key] = Math.min(d.max, Math.max(d.min, n));
        break;
      }
      case 'seed': o[d.key] = typeof v === 'number' && isFinite(v) ? v : d.def; break;
      case 'choice': o[d.key] = typeof v === 'string' && d.options.some(x => x.v === v) ? v : d.def; break;
      case 'color': o[d.key] = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d.def; break;
      case 'bool': o[d.key] = typeof v === 'boolean' ? v : d.def; break;
      case 'text': o[d.key] = typeof v === 'string' ? v : d.def; break;
    }
  }
  return o;
}

export function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

/** Náhodná variace: seedy nové, číselné parametry posunuté o malý kus rozsahu. */
export function vary(defs: ParamDef[], p: Params, rnd: () => number, amount = 0.14): Params {
  const o: Params = { ...p };
  for (const d of defs) {
    if (d.noVary) continue;
    if (d.type === 'seed') o[d.key] = Math.floor(rnd() * 9999);
    else if (d.type === 'range') {
      const span = d.max - d.min;
      let v = (p[d.key] as number) + (rnd() * 2 - 1) * span * amount;
      v = Math.round(v / d.step) * d.step;
      o[d.key] = +Math.min(d.max, Math.max(d.min, v)).toFixed(4);
    }
  }
  return o;
}
