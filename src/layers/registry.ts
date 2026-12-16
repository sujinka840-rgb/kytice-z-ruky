import type { StyleDef, FxDef, LayerKind } from './types';
import type { ParamDef } from '../schema';
import { LINE_STYLES } from './line/styles';
import { AREA_STYLES } from './area/styles';
import { BG_STYLES } from './bg/styles';
import { FX_LIST } from './fx/styles';
import { LINE_COMMON, AREA_COMMON, BG_COMMON } from './common';

export const STYLES: Record<LayerKind, StyleDef[]> = { line: LINE_STYLES, area: AREA_STYLES, bg: BG_STYLES };
export const COMMON: Record<LayerKind, ParamDef[]> = { line: LINE_COMMON, area: AREA_COMMON, bg: BG_COMMON };
export const FX = FX_LIST;
export const LAYER_LABEL: Record<LayerKind, string> = { line: 'Linka', area: 'Plocha', bg: 'Podklad' };

export function styleOf(kind: LayerKind, id: string): StyleDef {
  return STYLES[kind].find(s => s.id === id) || STYLES[kind][0];
}
export function fxOf(id: string): FxDef | undefined {
  return FX.find(f => f.id === id);
}
