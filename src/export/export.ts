// Export PNG (offscreen render ve vyšším rozlišení) a WebM (captureStream + MediaRecorder).
import type { Renderer } from '../render/renderer';
import type { State } from '../state';
import { aspectOf } from '../state';
import type { Assets } from '../assets';
import { buildTimeline } from '../anim';

export function exportSize(s: State, mult: number, maxTex: number): { W: number; H: number; clamped: boolean } {
  const a = aspectOf(s.aspect);
  let W = a.w * mult, H = a.h * mult;
  const lim = Math.min(maxTex, 8192);
  let clamped = false;
  if (Math.max(W, H) > lim) { const k = lim / Math.max(W, H); W = Math.floor(W * k); H = Math.floor(H * k); clamped = true; }
  return { W, H, clamped };
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

/** vyrenderuje snímek v plném rozlišení a vrátí PNG blob */
export async function renderPng(r: Renderer, s: State, assets: Assets, mult: number, time: number): Promise<{ blob: Blob; W: number; H: number; clamped: boolean }> {
  const cv = r.gl.canvas;
  const prev = [cv.width, cv.height];
  const { W, H, clamped } = exportSize(s, mult, r.gl.maxTex);
  cv.width = W; cv.height = H;
  r.render({ s, assets, W, H, time, t: Infinity, tl: null, mouse: { x: -1e4, y: -1e4, amp: 0 } });
  const blob: Blob = await new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('Export selhal'))), 'image/png'));
  cv.width = prev[0]; cv.height = prev[1];
  return { blob, W, H, clamped };
}

export async function exportPng(r: Renderer, s: State, assets: Assets, mult: number, time: number) {
  const { blob, W, H, clamped } = await renderPng(r, s, assets, mult, time);
  download(blob, `kytice-${stamp()}-${mult}x.png`);
  return { W, H, clamped };
}

export async function copyImage(r: Renderer, s: State, assets: Assets, time: number) {
  const { blob } = await renderPng(r, s, assets, 1, time);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

/**
 * WebM celé animace (kreslení -> rozkvět -> přání). Render běží v reálném čase
 * na skrytém plátně v rozlišení 1×, aby byl záznam plynulý.
 */
export async function exportWebm(r: Renderer, s: State, assets: Assets, onProgress: (p: number) => void, abort: { stop: boolean }): Promise<void> {
  const cv = r.gl.canvas;
  const prev = [cv.width, cv.height];
  const { W, H } = exportSize(s, 1, r.gl.maxTex);
  cv.width = W; cv.height = H;
  const tl = buildTimeline(s, assets);
  const dur = tl.total + 1.2;
  const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t)) || 'video/webm';
  const stream = cv.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>(res => { rec.onstop = () => res(); });
  rec.start(250);
  const t0 = performance.now();
  await new Promise<void>(res => {
    const step = () => {
      const t = (performance.now() - t0) / 1000;
      r.render({ s, assets, W, H, time: t, t, tl, mouse: { x: -1e4, y: -1e4, amp: 0 } });
      onProgress(Math.min(1, t / dur));
      if (t < dur && !abort.stop) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
  rec.stop();
  await done;
  stream.getTracks().forEach(t => t.stop());
  cv.width = prev[0]; cv.height = prev[1];
  if (!abort.stop) download(new Blob(chunks, { type: 'video/webm' }), `kytice-${stamp()}.webm`);
}
