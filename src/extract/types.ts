export interface ExtractOpts {
  mode: 'auto' | 'drawing' | 'photo';
  /** vstup je už vyčištěná maska (přednastavené kytky) */
  clean?: boolean;
  /** práh tahu 150–230 (extract.py: 178–205) */
  threshold: number;
  /** odstranit tečky: min. plocha (v px při ~1900 px výšce) */
  minDot: number;
  ignoreEdges: boolean;
  /** ruční ořez v normalizovaných souřadnicích zdroje */
  crop?: [number, number, number, number] | null;
  /** guma: trojice x,y,r v normalizovaných souřadnicích zdroje (r vůči delší straně) */
  erase?: number[];
  /** fotka: citlivost masky a hran 0..1 */
  maskSens: number;
  edgeSens: number;
}

export interface ExtractResult {
  w: number;
  h: number;
  /** binární maska tahu (0/1), w*h */
  line: Uint8Array;
  /** u fotky: maska květiny (plocha) */
  baseArea: Uint8Array | null;
  /** vektorové tahy, seřazené podle pořadí kreslení (souřadnice v px masky) */
  paths: Float32Array[];
  strokeW: number;
  mode: 'drawing' | 'photo';
  /** výřez masky v normalizovaných souřadnicích zdroje (pro náhled v panelu) */
  srcRect: [number, number, number, number];
  ms: number;
}

export interface FieldResult {
  w: number;
  h: number;
  /** RGBA: R = plocha SDF, G = linka SDF, B = vzdálenost od tahů (daleko), A = 255 */
  field: Uint8ClampedArray;
  /** RGBA šedá: lokální tloušťka tvaru 0..1 (květ = tlustý, stonek a listy = tenké) */
  part: Uint8ClampedArray;
  ms: number;
}

/** měřítka kódování vzdáleností v poli (vůči delší straně masky) */
export const FIELD_RA = 0.08;
export const FIELD_RL = 0.02;
export const FIELD_RF = 0.6;
/** maximální velikost masky (delší strana) */
export const MASK_MAX = 1024;

export type WorkerReq =
  | { id: number; type: 'extract'; image: ImageBitmap; opts: ExtractOpts }
  | { id: number; type: 'fromPaths'; w: number; h: number; paths: Float32Array[]; strokeW: number }
  | { id: number; type: 'field'; w: number; h: number; line: Uint8Array; baseArea: Uint8Array | null; closing: number };

export type WorkerRes =
  | { id: number; ok: true; result: ExtractResult | FieldResult }
  | { id: number; ok: false; error: string };
