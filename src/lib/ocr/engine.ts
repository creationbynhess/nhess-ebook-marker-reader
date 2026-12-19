/**
 * OCR engine. The app uses Tesseract.js (free, runs in the browser in its own Web Worker, no server).
 * Its worker, WebAssembly core and language data are served from this app's own folder (public/ocr/),
 * copied there by `npm install` (scripts/fetch-ocr-assets.mjs), so no CDN is needed and it works offline
 * after the first use.
 */
import type { OcrEngine, RawResult } from './types';

declare global { interface Window { __nhessTestOcr?: (png: string, lang: string) => Promise<RawResult> } }

const base = () => `${import.meta.env.BASE_URL}ocr`;

class TesseractEngine implements OcrEngine {
  private worker: import('tesseract.js').Worker | null = null;
  private lang = '';
  private chain: Promise<unknown> = Promise.resolve();

  private async ensure(lang: string) {
    if (this.worker && this.lang === lang) return this.worker;
    if (this.worker) { await this.worker.terminate(); this.worker = null; }
    const { createWorker } = await import('tesseract.js');
    const langs = lang.split('+');
    try {
      // 1st choice: the engine files shipped with this app (private, works offline)
      this.worker = await createWorker(langs, 1, { workerPath: `${base()}/worker.min.js`, corePath: `${base()}/core`, langPath: `${base()}/lang` });
    } catch (localError) {
      // last resort if the files were not copied at install time: the engine's public download (only engine files, never your text)
      try { this.worker = await createWorker(langs, 1); }
      catch { throw localError; }
    }
    this.lang = lang;
    return this.worker;
  }

  recognize(image: HTMLCanvasElement, lang: string, signal?: AbortSignal): Promise<RawResult> {
    // one page at a time: Tesseract keeps one image in memory per worker
    const run = async (): Promise<RawResult> => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const w = await this.ensure(lang);
      const { data } = await w.recognize(image, {}, { text: true, blocks: true });
      const words: RawResult['words'] = [];
      let line = 0, par = 0;
      for (const blk of data.blocks ?? []) for (const p of blk.paragraphs ?? []) { for (const l of p.lines ?? []) { for (const wd of l.words ?? []) {
        if (!wd.text?.trim()) continue;
        words.push({ t: wd.text, c: wd.confidence, box: [wd.bbox.x0, wd.bbox.y0, wd.bbox.x1, wd.bbox.y1], line, par });
      } line++; } par++; }
      return { width: image.width, height: image.height, words };
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  dispose() { void this.worker?.terminate(); this.worker = null; }
}

/** Test hook: lets automated tests supply recognition results without the WebAssembly engine. Not used in normal operation. */
class HookEngine implements OcrEngine {
  async recognize(image: HTMLCanvasElement, lang: string): Promise<RawResult> { return window.__nhessTestOcr!(image.toDataURL('image/png'), lang); }
  dispose() { /* nothing to release */ }
}

export function createEngine(): OcrEngine {
  return typeof window !== 'undefined' && window.__nhessTestOcr ? new HookEngine() : new TesseractEngine();
}
