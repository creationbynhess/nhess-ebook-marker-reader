/**
 * OCR service: recognizes pages one at a time, caches the result in IndexedDB, and tells the UI when
 * something changed. Shared by the PDF view, image view, Read Aloud, translator and the OCR panel.
 *
 * Nothing here ever changes the original file. Results are a separate cache (store "ocr").
 */
import { del, getAllByIndex, put } from '../db';
import type { PDFDocumentProxy } from '../pdf';
import { createEngine } from './engine';
import { DEFAULT_PREP, preprocess } from './preprocess';
import { averageConfidence, pageToText } from './text';
import type { OcrEngine, OcrPage, OcrWord, RawResult } from './types';

type Source = { kind: 'pdf'; doc: PDFDocumentProxy } | { kind: 'image'; blob: Blob };
export interface Batch { bookId: string; total: number; done: number; running: boolean; failed: number; current: number | null }

const keyOf = (bookId: string, unit: number) => `${bookId}:${unit}`;

class OcrService {
  private pages = new Map<string, OcrPage>();
  private loading = new Map<string, Promise<void>>();
  private sources = new Map<string, Source>();
  private inflight = new Map<string, Promise<OcrPage | null>>();
  private errors = new Map<string, string>();
  private busy = new Set<string>();
  private engine: OcrEngine | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private version = 0;
  private abort: AbortController | null = null;
  batch: Batch | null = null;
  engineError: string | null = null;

  // ---- store plumbing (useSyncExternalStore)
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  private emit() { this.version++; this.listeners.forEach((l) => l()); }

  attachPdf(bookId: string, doc: PDFDocumentProxy) { this.sources.set(bookId, { kind: 'pdf', doc }); void this.load(bookId); }
  attachImage(bookId: string, blob: Blob) { this.sources.set(bookId, { kind: 'image', blob }); void this.load(bookId); }
  detach(bookId: string, doc?: PDFDocumentProxy) {
    const s = this.sources.get(bookId);
    if (doc && s?.kind === 'pdf' && s.doc !== doc) return; // a newer view already attached
    this.stopBatch(); this.sources.delete(bookId);
    if (!this.sources.size) { this.engine?.dispose(); this.engine = null; }
  }

  load(bookId: string): Promise<void> {
    let p = this.loading.get(bookId);
    if (!p) {
      p = getAllByIndex<OcrPage>('ocr', 'bookId', bookId).then((rows) => { rows.forEach((r) => this.pages.set(r.key, r)); this.emit(); }).catch(() => undefined);
      this.loading.set(bookId, p);
    }
    return p;
  }

  get(bookId: string, unit: number): OcrPage | undefined { return this.pages.get(keyOf(bookId, unit)); }
  all(bookId: string): OcrPage[] { return [...this.pages.values()].filter((p) => p.bookId === bookId).sort((a, b) => a.unit - b.unit); }
  isBusy(bookId: string, unit: number) { return this.busy.has(keyOf(bookId, unit)); }
  anyBusy(bookId: string) { return [...this.busy].some((k) => k.startsWith(bookId + ':')); }
  errorFor(bookId: string, unit: number) { return this.errors.get(keyOf(bookId, unit)) ?? null; }
  textOf(bookId: string, unit: number): string | null { const p = this.get(bookId, unit); return p ? pageToText(p) : null; }

  /** Recognize one page (or return the cached result). `force` re-runs it, e.g. for "Retry". */
  async ensure(bookId: string, unit: number, lang: string, opts: { force?: boolean } = {}): Promise<OcrPage | null> {
    await this.load(bookId);
    const key = keyOf(bookId, unit);
    const cached = this.pages.get(key);
    if (cached && !opts.force && (cached.lang === lang || cached.edited)) return cached;
    let p = this.inflight.get(key);
    if (!p) {
      this.busy.add(key); this.errors.delete(key); this.emit();
      const run = () => this.recognizePage(bookId, unit, lang);
      p = this.queue.then(run, run).finally(() => { this.inflight.delete(key); this.busy.delete(key); this.emit(); });
      this.queue = p.catch(() => undefined);
      this.inflight.set(key, p);
    }
    return p;
  }

  private async renderSource(src: Source, unit: number): Promise<{ canvas: HTMLCanvasElement; w: number; h: number }> {
    if (src.kind === 'pdf') {
      const page = await src.doc.getPage(unit);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.max(1, Math.min(4, 2600 / Math.max(base.width, base.height)));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvas: c, viewport: vp, background: '#ffffff' }).promise;
      return { canvas: c, w: c.width, h: c.height };
    }
    const bmp = await createImageBitmap(src.blob);
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
    bmp.close?.();
    return { canvas: c, w: c.width, h: c.height };
  }

  private async recognizePage(bookId: string, unit: number, lang: string): Promise<OcrPage | null> {
    const key = keyOf(bookId, unit);
    const src = this.sources.get(bookId);
    if (!src) { this.errors.set(key, 'The book is not open, so this page could not be read.'); return null; }
    try {
      const { canvas, w, h } = await this.renderSource(src, unit);
      const prep = preprocess(canvas, w, h, DEFAULT_PREP);
      this.engine ??= createEngine();
      let raw: RawResult;
      try { raw = await this.engine.recognize(prep.canvas, lang); this.engineError = null; }
      catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        this.engineError = `Scanned-page reading (OCR) can't run in this preview page. It works in the installed or deployed app. Text-based books can already be listened to here.`;
        this.engine.dispose(); this.engine = null;
        throw new Error(this.engineError);
      }
      const page = toPage(bookId, unit, lang, raw, prep.angle, prep.steps);
      this.pages.set(key, page);
      await put('ocr', page);
      return page;
    } catch (e) {
      this.errors.set(key, (e as Error).message || 'Recognition failed.');
      return null;
    }
  }

  /** Recognize many pages in order, skipping pages that already have text. Reports progress through `batch`. */
  async runAll(bookId: string, total: number, first: number, lang: string, opts: { retryFailed?: boolean } = {}) {
    if (this.batch?.running) return;
    const ac = new AbortController(); this.abort = ac;
    this.batch = { bookId, total, done: 0, running: true, failed: 0, current: null };
    const units: number[] = [];
    for (let i = 0; i < total; i++) units.push(first + i);
    await this.load(bookId);
    for (const u of units) {
      if (ac.signal.aborted) break;
      const have = this.get(bookId, u);
      if (have && !opts.retryFailed) { this.batch.done++; continue; }
      if (have && opts.retryFailed && have.words.length) { this.batch.done++; continue; }
      this.batch.current = u; this.emit();
      const r = await this.ensure(bookId, u, lang, { force: !!have });
      if (!r) this.batch.failed++;
      this.batch.done++; this.emit();
      if (this.engineError) break; // no point continuing when the engine itself cannot start
    }
    this.batch.running = false; this.batch.current = null; this.abort = null; this.emit();
  }

  stopBatch() { this.abort?.abort(); if (this.batch) this.batch.running = false; this.emit(); }

  /** The user corrected a word. Confidence becomes 100 for that word (confirmed by a person). */
  async correctWord(bookId: string, unit: number, index: number, text: string) {
    const p = this.get(bookId, unit); if (!p || !p.words[index]) return;
    const words: OcrWord[] = p.words.map((w, i) => (i === index ? { ...w, t: text.trim() || w.t, c: 100 } : w));
    const next: OcrPage = { ...p, words, edited: true, conf: averageConfidence(words) };
    this.pages.set(p.key, next); await put('ocr', next); this.emit();
  }

  async clearBook(bookId: string) {
    this.stopBatch();
    for (const p of this.all(bookId)) { this.pages.delete(p.key); await del('ocr', p.key); }
    this.emit();
  }
}

function toPage(bookId: string, unit: number, lang: string, raw: RawResult, angle: number, steps: string[]): OcrPage {
  const { width: W, height: H } = raw;
  const th = (-angle * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
  const back = (x: number, y: number): [number, number] => { const dx = x - W / 2, dy = y - H / 2; return [(dx * cos - dy * sin + W / 2) / W, (dx * sin + dy * cos + H / 2) / H]; };
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  // dust and speckles on a scan often come back as stray marks such as "|" or "~": drop weak ones that have no letter or digit
  const words: OcrWord[] = raw.words.filter((w) => w.t.trim() && !(w.c < 70 && !/[\p{L}\p{N}]/u.test(w.t))).map((w) => {
    const [x0, y0, x1, y1] = w.box;
    const pts = [back(x0, y0), back(x1, y0), back(x0, y1), back(x1, y1)];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const r = (n: number) => Math.round(clamp(n) * 10000) / 10000;
    return { t: w.t.trim(), c: Math.round(w.c), b: [r(Math.min(...xs)), r(Math.min(...ys)), r(Math.max(...xs)), r(Math.max(...ys))], l: w.line, p: w.par };
  });
  return { key: keyOf(bookId, unit), bookId, unit, lang, conf: averageConfidence(words), words, edited: false, steps, at: Date.now() };
}

export const ocr = new OcrService();
