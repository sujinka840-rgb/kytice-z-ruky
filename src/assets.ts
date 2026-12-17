// Registr kytek (přednastavené + vlastní). Extrakce běží ve Web Workerech.
import type { ExtractOpts, ExtractResult, FieldResult, WorkerReq, WorkerRes } from './extract/types';
// worker vložený do bundlu (blob) – žádný samostatný soubor, který by Chrome z file:// nepustil
import ExtractWorker from './extract/worker.ts?worker&inline';

/** hidden = není ve výběru ani v kiosku, ale staré sdílené odkazy ji pořád načtou */
export const PRESETS: { key: string; name: string; hidden?: boolean }[] = [
  { key: 'rose', name: 'Růže' },
  { key: 'daisy', name: 'Kopretina' },
  { key: 'glass', name: 'Jiřina', hidden: true },
  { key: 'cactus', name: 'Kaktus' },
  { key: 'squares', name: 'Hortenzie' },
  { key: 'lav', name: 'Levandule' },
  { key: 'krokus', name: 'Krokus' },
  { key: 'sedmi', name: 'Sedmikráska' },
  { key: 'astra', name: 'Astra' },
  { key: 'sasanka', name: 'Sasanka' },
  { key: 'tulipan', name: 'Tulipán' },
];
// Masky jsou vložené jako data URL: build je pak jeden soubor a funguje i otevřený z disku (file://).
const MASKS = import.meta.glob('./flowers/*_m.png', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
export const presetUrl = (k: string) => MASKS[`./flowers/${k}_m.png`];

export const DEFAULT_EXTRACT: ExtractOpts = {
  mode: 'auto', threshold: 185, minDot: 90, ignoreEdges: true, crop: null, erase: [], maskSens: 0.5, edgeSens: 0.5,
};

export interface Asset {
  id: string;
  name: string;
  kind: 'preset' | 'custom';
  w: number;
  h: number;
  line: Uint8Array;
  baseArea: Uint8Array | null;
  paths: Float32Array[];
  strokeW: number;
  mode: 'drawing' | 'photo';
  srcRect: [number, number, number, number];
  ver: number;
  ms: number;
  fields: Map<number, HTMLCanvasElement>;
  /** mapa květ/stonek (lokální tloušťka) pro stejná uzavření jako fields */
  parts: Map<number, HTMLCanvasElement>;
  /** jen v této relaci: zdrojový obrázek pro přepočet extrakce */
  source?: { bitmap: ImageBitmap; opts: ExtractOpts; url: string };
  /** canvas masky tahu (náhled, ořez, guma) */
  maskCanvas?: HTMLCanvasElement;
}

type ReqNoId = WorkerReq extends infer T ? (T extends unknown ? Omit<T, 'id'> : never) : never;

class Pool {
  private ws: Worker[] = [];
  private next = 0;
  private id = 1;
  private wait = new Map<number, { res: (r: ExtractResult | FieldResult) => void; rej: (e: Error) => void }>();
  constructor(n: number) {
    for (let i = 0; i < n; i++) {
      const w = new ExtractWorker();
      w.onmessage = (e: MessageEvent<WorkerRes>) => {
        const m = e.data, h = this.wait.get(m.id);
        if (!h) return;
        this.wait.delete(m.id);
        if (m.ok) h.res(m.result); else h.rej(new Error(m.error));
      };
      this.ws.push(w);
    }
  }
  run<T extends ExtractResult | FieldResult>(req: ReqNoId, tr: Transferable[] = []): Promise<T> {
    const id = this.id++;
    const w = this.ws[this.next++ % this.ws.length];
    return new Promise<T>((res, rej) => {
      this.wait.set(id, { res: res as (r: ExtractResult | FieldResult) => void, rej });
      w.postMessage({ ...req, id }, tr);
    });
  }
}

export class Assets {
  private map = new Map<string, Asset>();
  private loading = new Map<string, Promise<Asset>>();
  private fieldPending = new Set<string>();
  private pool = new Pool(Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));
  onChange: () => void = () => {};

  get(id: string) { return this.map.get(id); }
  all() { return [...this.map.values()]; }

  /** přednastavená kytka (nebo už existující vlastní) */
  load(id: string): Promise<Asset> {
    const hit = this.map.get(id);
    if (hit) return Promise.resolve(hit);
    const l = this.loading.get(id);
    if (l) return l;
    const pr = PRESETS.find(p => p.key === id);
    if (!pr) return Promise.reject(new Error('Neznámá kytka: ' + id));
    const p = (async () => {
      const blob = await (await fetch(presetUrl(id))).blob();
      const bmp = await createImageBitmap(blob);
      const r = await this.pool.run<ExtractResult>({ type: 'extract', image: bmp, opts: { ...DEFAULT_EXTRACT, clean: true } }, [bmp]);
      const a = this.fromResult(id, pr.name, 'preset', r);
      this.map.set(id, a);
      this.onChange();
      return a;
    })();
    this.loading.set(id, p);
    p.catch(() => this.loading.delete(id));
    return p;
  }

  private fromResult(id: string, name: string, kind: 'preset' | 'custom', r: ExtractResult, prev?: Asset): Asset {
    return {
      id, name, kind, w: r.w, h: r.h, line: r.line, baseArea: r.baseArea, paths: r.paths, strokeW: r.strokeW,
      mode: r.mode, srcRect: r.srcRect, ver: (prev?.ver || 0) + 1, ms: r.ms, fields: new Map(), parts: new Map(), source: prev?.source,
    };
  }

  /** nahraná kresba / fotka */
  async addFromImage(file: Blob, name: string, opts: ExtractOpts, id = 'c' + Math.random().toString(36).slice(2, 7)): Promise<Asset> {
    const bitmap = await createImageBitmap(file);
    const url = URL.createObjectURL(file);
    const copy = await createImageBitmap(bitmap);
    const r = await this.pool.run<ExtractResult>({ type: 'extract', image: copy, opts }, [copy]);
    const a = this.fromResult(id, name, 'custom', r);
    a.source = { bitmap, opts: { ...opts }, url };
    this.map.set(id, a);
    this.onChange();
    return a;
  }

  /** přepočet extrakce s novými parametry (stejné id) */
  async reextract(id: string, opts: ExtractOpts): Promise<Asset> {
    const a = this.map.get(id);
    if (!a?.source) throw new Error('Chybí zdrojový obrázek.');
    const copy = await createImageBitmap(a.source.bitmap);
    const r = await this.pool.run<ExtractResult>({ type: 'extract', image: copy, opts }, [copy]);
    const n = this.fromResult(id, a.name, 'custom', r, a);
    n.source = { ...a.source, opts: { ...opts } };
    this.map.set(id, n);
    this.onChange();
    return n;
  }

  /** vlastní kresba z odkazu / autosave: jen tahy */
  async addFromPaths(id: string, name: string, w: number, h: number, paths: Float32Array[], strokeW: number): Promise<Asset> {
    const hit = this.map.get(id);
    if (hit) return hit;
    const r = await this.pool.run<ExtractResult>({ type: 'fromPaths', w, h, paths, strokeW });
    const a = this.fromResult(id, name, 'custom', r);
    this.map.set(id, a);
    this.onChange();
    return a;
  }

  /** distanční pole pro dané uzavření; když není hotové, spustí výpočet a vrátí null */
  field(a: Asset, closing: number): HTMLCanvasElement | null {
    const c = Math.round(closing);
    const hit = a.fields.get(c);
    if (hit) return hit;
    const key = `${a.id}:${a.ver}:${c}`;
    if (!this.fieldPending.has(key)) {
      this.fieldPending.add(key);
      this.pool.run<FieldResult>({ type: 'field', w: a.w, h: a.h, line: a.line.slice(), baseArea: a.baseArea ? a.baseArea.slice() : null, closing: c })
        .then(r => {
          this.fieldPending.delete(key);
          const cur = this.map.get(a.id);
          if (!cur || cur.ver !== a.ver) return;
          const cv = document.createElement('canvas');
          cv.width = r.w; cv.height = r.h;
          cv.getContext('2d')!.putImageData(new ImageData(r.field as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0);
          const pc = document.createElement('canvas');
          pc.width = r.w; pc.height = r.h;
          pc.getContext('2d')!.putImageData(new ImageData(r.part as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0);
          // drž jen pár verzí uzavření v paměti
          if (cur.fields.size > 3) { const k0 = cur.fields.keys().next().value!; cur.fields.delete(k0); cur.parts.delete(k0); }
          cur.fields.set(c, cv);
          cur.parts.set(c, pc);
          this.onChange();
        })
        .catch(e => { this.fieldPending.delete(key); console.warn(e); });
    }
    // dočasně použij nejbližší hotové pole
    let best: HTMLCanvasElement | null = null, bd = Infinity;
    for (const [k, v] of a.fields) if (Math.abs(k - c) < bd) { bd = Math.abs(k - c); best = v; }
    return best;
  }

  /** mapa květ/stonek ke stejnému poli, jaké vrátí field() */
  part(a: Asset, closing: number): HTMLCanvasElement | null {
    const c = Math.round(closing);
    let best: HTMLCanvasElement | null = null, bd = Infinity;
    for (const [k, v] of a.parts) if (Math.abs(k - c) < bd) { bd = Math.abs(k - c); best = v; }
    return best;
  }

  /** maska tahu jako canvas (náhledy) */
  maskCanvas(a: Asset): HTMLCanvasElement {
    if (a.maskCanvas) return a.maskCanvas;
    const cv = document.createElement('canvas');
    cv.width = a.w; cv.height = a.h;
    const c = cv.getContext('2d')!;
    const im = c.createImageData(a.w, a.h);
    for (let i = 0; i < a.w * a.h; i++) {
      const v = a.line[i] ? 255 : 0;
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255;
      im.data[i * 4 + 3] = v;
    }
    c.putImageData(im, 0, 0);
    a.maskCanvas = cv;
    return cv;
  }
}
