import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';

// The worker file is bundled by Vite and cached by the service worker (no CDN needed).
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export { pdfjs };
export type { PDFDocumentProxy };

export async function openPdf(blob: Blob): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(await blob.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

/** Release the worker and memory held by a document (destroy lives on the loading task). */
export async function closePdf(doc: PDFDocumentProxy | null | undefined): Promise<void> {
  try { await doc?.loadingTask.destroy(); } catch { /* already closed */ }
}

/** Text of one page, for Read Aloud. Joins hyphenated line breaks. */
export async function pageText(doc: PDFDocumentProxy, pageNumber: number): Promise<string> {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  let out = '';
  for (const raw of content.items) {
    const item = raw as { str?: string; hasEOL?: boolean };
    if (typeof item.str !== 'string') continue;
    out += item.str;
    if (item.hasEOL) out += '\n';
  }
  return out
    .replace(/-\n(?=[a-z])/g, '')
    .replace(/\n(?!\n)/g, ' ')
    .replace(/[ \t ]+/g, ' ')
    .trim();
}

/** True when the PDF has real selectable text (false = probably scanned images). */
export async function detectText(doc: PDFDocumentProxy): Promise<boolean> {
  const n = doc.numPages;
  const sample = Array.from(new Set([1, 2, 3, Math.ceil(n / 2), n].filter((p) => p >= 1 && p <= n)));
  let chars = 0;
  for (const p of sample) {
    chars += (await pageText(doc, p)).replace(/\s/g, '').length;
    if (chars > 40) return true;
  }
  return chars > 40;
}

export async function renderCover(doc: PDFDocumentProxy, width = 360): Promise<Blob | undefined> {
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, viewport, background: '#ffffff' }).promise;
    return await new Promise<Blob | undefined>((res) => canvas.toBlob((b) => res(b ?? undefined), 'image/jpeg', 0.8));
  } catch {
    return undefined;
  }
}
