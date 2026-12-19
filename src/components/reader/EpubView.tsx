import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Epub } from '../../lib/epub';
import { paintAnnotations, paintSpeaking, selectionAnchor } from '../../lib/anchor';
import { Icon } from '../ui';
import { ocr } from '../../lib/ocr/service';
import { useOcrVersion } from '../../lib/ocr/useOcr';
import { wordsToParagraphs } from '../../lib/ocr/text';
import { LOW_CONFIDENCE } from '../../lib/ocr/types';
import { isTyping, prefersReducedMotion, type ReaderHandle, type ViewProps } from './types';

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

export const EpubView = forwardRef<ReaderHandle, ViewProps>(function EpubView(props, ref) {
  const { book, blob, settings, annotations, speaking } = props;
  const [epub, setEpub] = useState<Epub | null>(null);
  const [spine, setSpine] = useState(() => (props.initial?.kind === 'epub' ? Math.max(0, props.initial.spine) : 0));
  const [chapterReady, setChapterReady] = useState(0);
  const [pct, setPct] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const pendingScroll = useRef<number | null>(props.initial?.kind === 'epub' ? props.initial.scroll : 0);
  const pendingAnn = useRef<string | null>(null);
  const pendingFrag = useRef<string | null>(null);
  const restored = useRef(false);
  const lastSpoken = useRef<string | null>(null);
  const total = epub?.spine.length ?? book.units;
  const propsRef = useRef(props);
  propsRef.current = props;

  // ---- pictures (JPG/PNG/WEBP): recognize the text on this device and show it under the image
  const isImage = book.source === 'image';
  useOcrVersion();
  const ocrPage = isImage ? ocr.get(book.id, 0) : undefined;
  const ocrKey = ocrPage ? `${ocrPage.at}:${ocrPage.words.length}:${ocrPage.words.map((w) => w.t).join('').length}` : '';
  useEffect(() => { if (!isImage) return; ocr.attachImage(book.id, blob); return () => ocr.detach(book.id); }, [isImage, book.id, blob]);
  useEffect(() => {
    if (!isImage || !settings.ocrAuto) return;
    if (ocr.get(book.id, 0) || ocr.isBusy(book.id, 0) || ocr.errorFor(book.id, 0)) return;
    void ocr.ensure(book.id, 0, settings.ocrLang);
  }, [isImage, settings.ocrAuto, settings.ocrLang, book.id, ocrPage]);

  useEffect(() => {
    let alive = true;
    let e: Epub | null = null;
    const paras = isImage ? wordsToParagraphs(ocr.get(book.id, 0)?.words ?? []) : [];
    Epub.openAny(blob, props.book.source, props.book.fileName, paras).then((x) => {
      if (!alive) { x.dispose(); return; }
      e = x; setEpub(x);
      setSpine((s) => clamp(s, 0, x.spine.length - 1));
      propsRef.current.onReady({ toc: x.toc, unitCount: x.spine.length });
    }).catch((err) => propsRef.current.onError(`Could not open this book (${err?.message ?? err}).`));
    return () => { alive = false; e?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob, ocrKey]);

  const scrollRatio = () => {
    const st = stageRef.current;
    if (!st) return 0;
    const max = st.scrollHeight - st.clientHeight;
    return max > 4 ? clamp(st.scrollTop / max, 0, 1) : 0;
  };

  const report = useCallback(() => {
    if (!restored.current || !epub) return;
    const scroll = scrollRatio();
    let p = ((spine + scroll) / total) * 100;
    if (spine === total - 1 && scroll >= 0.97) p = 100;
    setPct(p);
    propsRef.current.onLocation({ kind: 'epub', spine, scroll, title: epub.titleForSpine(spine) }, p);
  }, [epub, spine, total]);

  const focusAnnotation = useCallback((id: string) => {
    const el = contentRef.current?.querySelector<HTMLElement>(`[data-ann="${id}"]`);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    el.classList.add('nh-flash');
    window.setTimeout(() => el.classList.remove('nh-flash'), 1800);
    return true;
  }, []);

  // ---- render chapter
  useEffect(() => {
    if (!epub) return;
    let cancelled = false;
    (async () => {
      epub.releaseUrls();
      const node = await epub.chapterNode(clamp(spine, 0, epub.spine.length - 1));
      if (cancelled || !contentRef.current) return;
      contentRef.current.replaceChildren(...Array.from(node.childNodes));
      setChapterReady((n) => n + 1);
      const imgs = Array.from(contentRef.current.querySelectorAll('img'));
      await Promise.race([Promise.all(imgs.map((i) => i.decode?.().catch(() => {}))), new Promise((r) => setTimeout(r, 900))]);
      if (cancelled) return;
      requestAnimationFrame(() => {
        if (cancelled) return;
        const st = stageRef.current!;
        if (pendingFrag.current) {
          const id = pendingFrag.current;
          const t = contentRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}, [name="${CSS.escape(id)}"]`);
          if (t) t.scrollIntoView({ block: 'start' }); else st.scrollTop = 0;
          pendingFrag.current = null;
        } else {
          const max = st.scrollHeight - st.clientHeight;
          st.scrollTop = (pendingScroll.current ?? 0) * Math.max(0, max);
        }
        pendingScroll.current = null;
        restored.current = true;
        report();
        if (pendingAnn.current) { focusAnnotation(pendingAnn.current); pendingAnn.current = null; }
      });
    })().catch((e) => propsRef.current.onError(`Could not show this chapter (${e?.message ?? e}).`));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epub, spine]);

  // ---- paint annotations + speaking passage
  const chapterAnns = useMemo(() => annotations.filter((a) => a.unit === spine && a.kind !== 'bookmark'), [annotations, spine]);
  useEffect(() => {
    const el = contentRef.current;
    if (!el || !chapterReady) return;
    paintAnnotations(el, chapterAnns);
    const text = speaking && speaking.unit === spine ? speaking.text : null;
    const first = paintSpeaking(el, text);
    if (first && text !== lastSpoken.current) first.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    lastSpoken.current = text;
  }, [chapterAnns, speaking, spine, chapterReady]);

  // ---- selection
  useEffect(() => {
    let t: number | undefined;
    const h = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const el = contentRef.current;
        const a = el ? selectionAnchor(el as HTMLElement) : null;
        propsRef.current.onSelection(a ? { unit: spine, anchor: a } : null);
      }, 160);
    };
    document.addEventListener('selectionchange', h);
    return () => { document.removeEventListener('selectionchange', h); window.clearTimeout(t); };
  }, [spine]);

  const goChapter = useCallback((n: number, frag?: string) => {
    const target = clamp(n, 0, total - 1);
    window.getSelection()?.removeAllRanges();
    if (target === spine) {
      if (frag) { contentRef.current?.querySelector<HTMLElement>(`#${CSS.escape(frag)}`)?.scrollIntoView({ block: 'start' }); }
      return;
    }
    restored.current = false;
    pendingScroll.current = 0;
    pendingFrag.current = frag ?? null;
    setSpine(target);
  }, [spine, total]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); goChapter(spine + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goChapter(spine - 1); }
      else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); const st = stageRef.current; st?.scrollBy({ top: st.clientHeight * 0.9 * (e.shiftKey ? -1 : 1), behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [goChapter, spine]);

  useImperativeHandle(ref, () => ({
    goTo: ({ unit, scroll, annotationId, frag }) => {
      const target = clamp(unit, 0, total - 1);
      if (target === spine) {
        if (annotationId && focusAnnotation(annotationId)) return;
        if (frag) { goChapter(target, frag); return; }
        const st = stageRef.current;
        if (st && scroll != null) st.scrollTop = scroll * Math.max(0, st.scrollHeight - st.clientHeight);
        return;
      }
      restored.current = false;
      pendingScroll.current = scroll ?? 0;
      pendingAnn.current = annotationId ?? null;
      pendingFrag.current = frag ?? null;
      window.getSelection()?.removeAllRanges();
      setSpine(target);
    },
    getUnitText: async (unit) => (epub ? epub.chapterText(clamp(unit, 0, epub.spine.length - 1)) : ''),
    unitCount: total,
    currentLocation: () => ({ kind: 'epub', spine, scroll: scrollRatio(), title: epub?.titleForSpine(spine) }),
    unitLabel: (u) => epub?.titleForSpine(u) ?? `Chapter ${u + 1}`,
  }), [epub, spine, total, focusAnnotation, goChapter]);

  const s = settings;
  return (
    <div className="view epub-view">
      <div className="stage epub-stage" ref={stageRef}
        onScroll={() => { const st = stageRef.current as unknown as { _t?: number }; window.clearTimeout(st._t); st._t = window.setTimeout(report, 250); }}
        onClick={(e) => {
          const t = e.target as HTMLElement;
          const a = t.closest<HTMLAnchorElement>('a[data-spine]');
          if (a) { e.preventDefault(); goChapter(parseInt(a.dataset.spine!, 10), a.dataset.frag || undefined); return; }
          if (t.closest('a[href="#"]')) { e.preventDefault(); return; }
          const m = t.closest<HTMLElement>('.nh-mark');
          if (m && window.getSelection()?.isCollapsed) propsRef.current.onMarkClick(m.dataset.ann!, m.getBoundingClientRect());
        }}>
        {isImage && (
          <div className="banner ocr-note" role="status">
            <Icon name="scan" size={18} />
            {ocr.isBusy(book.id, 0) ? <span><b>Picture.</b> Recognizing the text on this device…</span>
              : ocrPage ? <span><b>Text recognized</b> ({ocrPage.conf}% confidence{ocrPage.conf < LOW_CONFIDENCE ? ': may contain mistakes' : ''}). {ocrPage.words.length === 0 ? 'No text was found in this picture.' : 'It is shown below the picture.'}</span>
              : ocr.errorFor(book.id, 0) ? <span><b>Picture.</b> {ocr.errorFor(book.id, 0)}</span>
              : <span><b>Picture.</b> Recognize its text to highlight, translate and listen.</span>}
            {!ocr.isBusy(book.id, 0) && !ocrPage && <button className="btn primary sm" onClick={() => void ocr.ensure(book.id, 0, settings.ocrLang)}>{ocr.errorFor(book.id, 0) ? 'Retry' : 'Recognize text'}</button>}
            <button className="btn ghost sm" onClick={() => props.onOpenOcr?.()}>OCR options</button>
          </div>
        )}
        <article ref={contentRef} className="epub-content" tabIndex={-1} aria-label={epub ? epub.titleForSpine(spine) : 'Chapter'}
          style={{ fontSize: `${(18 * s.fontSize) / 100}px`, lineHeight: s.lineHeight, maxWidth: `${s.contentWidth}px` }} />
        {epub && (
          <div className="epub-end">
            {spine < total - 1
              ? <button className="btn primary" onClick={() => goChapter(spine + 1)}>Next chapter <Icon name="right" size={18} /></button>
              : <p className="muted">You have reached the end of this book.</p>}
          </div>
        )}
        {!epub && <div className="view-loading"><div className="spinner" /><p>Opening book…</p></div>}
      </div>

      <div className="viewbar" role="toolbar" aria-label="Chapter controls">
        <div className="vb-group">
          <button className="icon-btn" onClick={() => goChapter(spine - 1)} disabled={spine <= 0} aria-label="Previous chapter"><Icon name="left" /></button>
          <span className="vb-title" title={epub?.titleForSpine(spine)}>{epub ? epub.titleForSpine(spine) : '…'}</span>
          <button className="icon-btn" onClick={() => goChapter(spine + 1)} disabled={spine >= total - 1} aria-label="Next chapter"><Icon name="right" /></button>
        </div>
        <div className="vb-group"><span className="zoomval" aria-live="off">{Math.round(pct)}%</span></div>
      </div>
    </div>
  );
});
