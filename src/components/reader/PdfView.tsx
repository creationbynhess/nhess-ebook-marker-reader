import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import 'pdfjs-dist/web/pdf_viewer.css';
import { closePdf, openPdf, pageText, pdfjs, type PDFDocumentProxy } from '../../lib/pdf';
import { paintAnnotations, paintSpeaking, selectionAnchor } from '../../lib/anchor';
import { Icon } from '../ui';
import { ocr } from '../../lib/ocr/service';
import { useOcrVersion } from '../../lib/ocr/useOcr';
import { LOW_CONFIDENCE } from '../../lib/ocr/types';
import { isTyping, prefersReducedMotion, type ReaderHandle, type ViewProps } from './types';

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

export const PdfView = forwardRef<ReaderHandle, ViewProps>(function PdfView(props, ref) {
  const { book, blob, settings, annotations, speaking } = props;
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => (props.initial?.kind === 'pdf' ? Math.max(1, props.initial.page) : 1));
  const [fit, setFit] = useState<'width' | 'page' | 'custom'>('width');
  const [custom, setCustom] = useState(1.2);
  const [effScale, setEffScale] = useState(1);
  const [stageTick, setStageTick] = useState(0);
  const [textReady, setTextReady] = useState(0);
  const [pageInput, setPageInput] = useState('');
  const [bannerOpen, setBannerOpen] = useState(true);
  const [rendering, setRendering] = useState(true);
  const [pageEmpty, setPageEmpty] = useState(false); // this page has no selectable text (a scan)
  useOcrVersion();

  const stageRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef<number | null>(props.initial?.kind === 'pdf' ? props.initial.scroll : 0);
  const pendingAnn = useRef<string | null>(null);
  const restored = useRef(false);
  const lastSpoken = useRef<string | null>(null);
  const total = doc?.numPages ?? book.units;
  const propsRef = useRef(props);
  propsRef.current = props;

  // ---- load document
  useEffect(() => {
    let alive = true;
    let d: PDFDocumentProxy | null = null;
    openPdf(blob).then((x) => {
      if (!alive) { void closePdf(x); return; }
      d = x; setDoc(x);
      ocr.attachPdf(book.id, x);
      propsRef.current.onReady({ toc: [], unitCount: x.numPages });
      setPage((p) => clamp(p, 1, x.numPages));
    }).catch((e) => propsRef.current.onError(`Could not open this PDF (${e?.message ?? e}).`));
    return () => { alive = false; if (d) ocr.detach(book.id, d); void closePdf(d); };
  }, [blob, book.id]);

  // ---- observe stage size (for fit modes)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let t: number | undefined;
    const ro = new ResizeObserver(() => { window.clearTimeout(t); t = window.setTimeout(() => setStageTick((n) => n + 1), 150); });
    ro.observe(el);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, []);

  const report = useCallback(() => {
    const st = stageRef.current;
    if (!st || !restored.current) return;
    const max = st.scrollHeight - st.clientHeight;
    const scroll = max > 4 ? clamp(st.scrollTop / max, 0, 1) : 0;
    const pct = total > 1 ? ((page - 1) / (total - 1)) * 100 : 100;
    propsRef.current.onLocation({ kind: 'pdf', page, scroll }, pct);
  }, [page, total]);

  const focusAnnotation = useCallback((id: string) => {
    const el = textRef.current?.querySelector<HTMLElement>(`[data-ann="${id}"]`);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    el.classList.add('nh-flash');
    window.setTimeout(() => el.classList.remove('nh-flash'), 1800);
    return true;
  }, []);

  // ---- render current page
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | undefined;
    let layer: { cancel: () => void; render: () => Promise<unknown> } | undefined;
    setRendering(true);
    (async () => {
      const p = await doc.getPage(clamp(page, 1, doc.numPages));
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const stage = stageRef.current!;
      const cw = Math.max(200, stage.clientWidth - 32), ch = Math.max(200, stage.clientHeight - 32);
      const s = fit === 'width' ? cw / base.width : fit === 'page' ? Math.min(cw / base.width, ch / base.height) : custom;
      const scale = clamp(s, 0.25, 5);
      setEffScale(scale);
      const viewport = p.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      const canvas = canvasRef.current!, pageDiv = pageRef.current!, textDiv = textRef.current!;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      pageDiv.style.width = `${Math.floor(viewport.width)}px`;
      pageDiv.style.height = `${Math.floor(viewport.height)}px`;
      pageDiv.style.setProperty('--scale-factor', String(scale));
      // pdf.js only defines --total-scale-factor inside ".pdfViewer .page"; this page container is
      // custom, so without this the text layer font sizes fall back and marks drift off the glyphs.
      pageDiv.style.setProperty('--total-scale-factor', String(scale));
      pageDiv.style.setProperty('--user-unit', '1');
      task = p.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await task.promise;
      if (cancelled) return;
      textDiv.replaceChildren();
      layer = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: textDiv, viewport });
      await layer.render();
      if (cancelled) return;
      setPageEmpty(!(textDiv.textContent ?? '').trim());
      setTextReady((n) => n + 1);
      setRendering(false);
      // restore scroll position, then allow reporting
      requestAnimationFrame(() => {
        if (cancelled) return;
        const max = stage.scrollHeight - stage.clientHeight;
        stage.scrollTop = pendingScroll.current != null ? clamp(pendingScroll.current, 0, 1) * Math.max(0, max) : 0;
        pendingScroll.current = null;
        restored.current = true;
        report();
        if (pendingAnn.current) { focusAnnotation(pendingAnn.current); pendingAnn.current = null; }
      });
    })().catch((e) => {
      if (e?.name === 'RenderingCancelledException' || cancelled) return;
      propsRef.current.onError(`Could not draw page ${page} (${e?.message ?? e}).`);
    });
    return () => { cancelled = true; try { task?.cancel(); layer?.cancel(); } catch { /* ignore */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, page, fit, custom, stageTick]);

  // ---- scanned page: recognize it automatically (once; failures are not retried in a loop)
  const ocrPage = ocr.get(book.id, page);
  useEffect(() => {
    if (!doc || rendering || !pageEmpty || !settings.ocrAuto) return;
    if (ocr.get(book.id, page) || ocr.isBusy(book.id, page) || ocr.errorFor(book.id, page)) return;
    void ocr.ensure(book.id, page, settings.ocrLang);
  }, [doc, rendering, pageEmpty, page, settings.ocrAuto, settings.ocrLang, book.id, ocrPage]);

  // ---- scanned page: lay the recognized words over the picture as invisible, selectable text
  useEffect(() => {
    const el = textRef.current, pg = pageRef.current;
    if (!el || !pg || !textReady || !pageEmpty) return;
    el.replaceChildren();
    if (!ocrPage) return;
    const W = pg.clientWidth, H = pg.clientHeight;
    const frag = document.createDocumentFragment();
    // every word on a line shares the line's top and height, so selections and highlights look like one clean band
    const band = new Map<string, [number, number]>();
    for (const w of ocrPage.words) { const k = `${w.p}-${w.l}`; const b = band.get(k); band.set(k, b ? [Math.min(b[0], w.b[1]), Math.max(b[1], w.b[3])] : [w.b[1], w.b[3]]); }
    ocrPage.words.forEach((w) => {
      const [x0, , x1] = w.b;
      const [y0, y1] = band.get(`${w.p}-${w.l}`) ?? [w.b[1], w.b[3]];
      const s = document.createElement('span');
      s.className = 'ocr-w' + (w.c < LOW_CONFIDENCE ? ' ocr-low' : '');
      const fs = Math.max(6, (y1 - y0) * H * 0.82);
      s.style.left = `${x0 * W}px`; s.style.top = `${y0 * H}px`; s.style.fontSize = `${fs}px`;
      s.dataset.w = String((x1 - x0) * W + fs * 0.25);
      s.textContent = w.t + ' ';
      frag.appendChild(s);
    });
    el.appendChild(frag);
    el.querySelectorAll<HTMLElement>('.ocr-w').forEach((s) => { // stretch each word to the width it has on the page
      const natural = s.offsetWidth, target = parseFloat(s.dataset.w ?? '0');
      if (natural > 0 && target > 0) s.style.transform = `scaleX(${Math.max(0.5, Math.min(2.2, target / natural)).toFixed(3)})`;
    });
  }, [textReady, pageEmpty, ocrPage, effScale]);

  // ---- paint saved annotations + the passage being read aloud
  const pageAnns = useMemo(() => annotations.filter((a) => a.unit === page && a.kind !== 'bookmark'), [annotations, page]);
  useEffect(() => {
    const el = textRef.current;
    if (!el || !textReady) return;
    paintAnnotations(el, pageAnns);
    const text = speaking && speaking.unit === page ? speaking.text : null;
    const first = paintSpeaking(el, text);
    if (first && text !== lastSpoken.current) first.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    lastSpoken.current = text;
  }, [pageAnns, speaking, page, textReady, ocrPage, pageEmpty]);

  // ---- selection -> toolbar
  useEffect(() => {
    let t: number | undefined;
    const h = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const el = textRef.current;
        const a = el ? selectionAnchor(el) : null;
        propsRef.current.onSelection(a ? { unit: page, anchor: a } : null);
      }, 160);
    };
    document.addEventListener('selectionchange', h);
    return () => { document.removeEventListener('selectionchange', h); window.clearTimeout(t); };
  }, [page]);

  const go = useCallback((n: number) => {
    const target = clamp(n, 1, total);
    if (target === page) return;
    restored.current = false;
    pendingScroll.current = 0;
    window.getSelection()?.removeAllRanges();
    setPage(target);
  }, [page, total]);

  // ---- keyboard
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(page + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(page - 1); }
      else if (e.key === 'Home') go(1);
      else if (e.key === 'End') go(total);
      else if (e.key === '+' || e.key === '=') { setFit('custom'); setCustom(clamp(effScale * 1.15, 0.25, 5)); }
      else if (e.key === '-') { setFit('custom'); setCustom(clamp(effScale / 1.15, 0.25, 5)); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [go, page, total, effScale]);

  useImperativeHandle(ref, () => ({
    goTo: ({ unit, scroll, annotationId }) => {
      const target = clamp(unit, 1, total);
      pendingAnn.current = annotationId ?? null;
      if (target === page) {
        if (annotationId && focusAnnotation(annotationId)) pendingAnn.current = null;
        else if (scroll != null && stageRef.current) { const st = stageRef.current; st.scrollTop = scroll * Math.max(0, st.scrollHeight - st.clientHeight); }
        return;
      }
      restored.current = false;
      pendingScroll.current = scroll ?? 0;
      setPage(target);
    },
    getUnitText: async (unit) => {
      if (!doc) return '';
      const u = clamp(unit, 1, doc.numPages);
      const t = await pageText(doc, u);
      if (t) return t;
      // scanned page: use (or create) the recognized text
      const r = await ocr.ensure(book.id, u, propsRef.current.settings.ocrLang);
      if (!r) throw new Error(ocr.errorFor(book.id, u) ?? ocr.engineError ?? 'Text recognition failed for this page.');
      return ocr.textOf(book.id, u) ?? '';
    },
    unitCount: total,
    currentLocation: () => {
      const st = stageRef.current;
      const max = st ? st.scrollHeight - st.clientHeight : 0;
      return { kind: 'pdf', page, scroll: st && max > 4 ? clamp(st.scrollTop / max, 0, 1) : 0 };
    },
    unitLabel: (u) => `Page ${u}`,
  }), [doc, page, total, focusAnnotation, book.id]);

  const invert = settings.readerTheme === 'night' || settings.readerTheme === 'slate';
  const filter = invert ? 'pdf-inv' : settings.readerTheme === 'sepia' ? 'pdf-sepia' : '';
  const zoomPct = Math.round(effScale * 100);

  return (
    <div className="view pdf-view">
      <div className="stage pdf-stage" ref={stageRef} onScroll={() => { if (restored.current) { window.clearTimeout((stageRef.current as unknown as { _t?: number })._t); (stageRef.current as unknown as { _t?: number })._t = window.setTimeout(report, 250); } }}
        onClick={(e) => {
          const m = (e.target as HTMLElement).closest<HTMLElement>('.nh-mark');
          if (m && window.getSelection()?.isCollapsed) propsRef.current.onMarkClick(m.dataset.ann!, m.getBoundingClientRect());
        }}>
        {pageEmpty && !rendering && bannerOpen && (
          <div className="banner ocr-note" role="status">
            <Icon name="scan" size={18} />
            {ocr.isBusy(book.id, page) ? <span><b>Scanned page.</b> Recognizing the text on this device…</span>
              : ocrPage ? <span><b>Scanned page, text recognized</b> ({ocrPage.conf}% confidence{ocrPage.conf < LOW_CONFIDENCE ? ': may contain mistakes' : ''}). {ocrPage.words.length === 0 ? 'No text was found on this page.' : ''}</span>
              : ocr.errorFor(book.id, page) ? <span><b>Scanned page.</b> {ocr.errorFor(book.id, page)}</span>
              : <span><b>Scanned page.</b> This page is a picture. Recognize its text to highlight, search and listen.</span>}
            {!ocr.isBusy(book.id, page) && !ocrPage && <button className="btn primary sm" onClick={() => void ocr.ensure(book.id, page, settings.ocrLang)}>{ocr.errorFor(book.id, page) ? 'Retry' : 'Recognize text'}</button>}
            <button className="btn ghost sm" onClick={() => props.onOpenOcr?.()}>OCR options</button>
            <button className="icon-btn sm" onClick={() => setBannerOpen(false)} aria-label="Dismiss"><Icon name="close" size={16} /></button>
          </div>
        )}
        <div className={`pdf-page ${filter} ${rendering ? 'is-loading' : ''}`} ref={pageRef}>
          <canvas ref={canvasRef} aria-label={`Page ${page} of ${total}`} />
          <div className="textLayer" ref={textRef} />
        </div>
      </div>

      <div className="viewbar" role="toolbar" aria-label="Page and zoom controls">
        <div className="vb-group">
          <button className="icon-btn" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page"><Icon name="left" /></button>
          <form className="pagejump" onSubmit={(e) => { e.preventDefault(); const n = parseInt(pageInput, 10); if (!Number.isNaN(n)) go(n); setPageInput(''); (document.activeElement as HTMLElement)?.blur(); }}>
            <input inputMode="numeric" aria-label="Go to page number" placeholder={String(page)} value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))} />
            <span>/ {total}</span>
          </form>
          <button className="icon-btn" onClick={() => go(page + 1)} disabled={page >= total} aria-label="Next page"><Icon name="right" /></button>
        </div>
        <div className="vb-group">
          <button className="icon-btn" onClick={() => { setFit('custom'); setCustom(clamp(effScale / 1.15, 0.25, 5)); }} aria-label="Zoom out"><Icon name="zoomOut" /></button>
          <span className="zoomval" aria-live="polite">{zoomPct}%</span>
          <button className="icon-btn" onClick={() => { setFit('custom'); setCustom(clamp(effScale * 1.15, 0.25, 5)); }} aria-label="Zoom in"><Icon name="zoomIn" /></button>
          <button className={`icon-btn ${fit === 'width' ? 'on' : ''}`} onClick={() => setFit('width')} aria-label="Fit to width" title="Fit to width"><Icon name="fitW" /></button>
          <button className={`icon-btn ${fit === 'page' ? 'on' : ''}`} onClick={() => setFit('page')} aria-label="Fit to page" title="Fit to page"><Icon name="fitP" /></button>
        </div>
      </div>
    </div>
  );
});
