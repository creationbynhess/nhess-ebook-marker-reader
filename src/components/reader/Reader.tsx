import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Annotation, Book, Locator } from '../../lib/types';
import { HIGHLIGHT_COLORS } from '../../lib/types';
import type { TocItem } from '../../lib/epub';
import {
  DebouncedSaver, SessionTracker, addAnnotation, deleteAnnotation, getBook, getBookBlob, getProgress,
  listAnnotations, markOpened, saveProgress, updateAnnotation,
} from '../../lib/library';
import { onDataChange } from '../../lib/db';
import { navigate, useSettings, useToast } from '../../state';
import { Icon, Modal } from '../ui';
import { EpubView } from './EpubView';
import { PdfView } from './PdfView';
import { OcrPanel } from './OcrPanel';
import { ReadAloud } from './ReadAloud';
import { ColorDots, SidePanel } from './SidePanel';
import type { ReaderHandle, SelectionInfo } from './types';
import { ReaderSettings } from './ReaderSettings';
import { TranslatePanel } from './TranslatePanel';

interface Loaded { book: Book; blob: Blob; initial: Locator | null; hasProgress: boolean; percent: number }

export function Reader({ id, openAudio }: { id: string; openAudio: boolean }) {
  const { settings, update } = useSettings();
  const { toast } = useToast();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [anns, setAnns] = useState<Annotation[]>([]);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [loc, setLoc] = useState<Locator | null>(null);
  const [percent, setPercent] = useState(0);
  const [panel, setPanel] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [audio, setAudio] = useState(openAudio);
  const [sel, setSel] = useState<SelectionInfo | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [lastColor, setLastColor] = useState('blue');
  const [markPop, setMarkPop] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [popNote, setPopNote] = useState<string | null>(null);
  const [bmModal, setBmModal] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState<{ unit: number; text: string | null } | null>(null);
  const [tr, setTr] = useState<{ selection: string | null } | null>(null);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [chrome, setChrome] = useState(true);

  const handle = useRef<ReaderHandle | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const tracker = useRef<SessionTracker | null>(null);
  const saver = useRef(new DebouncedSaver<{ bookId: string; locator: Locator; percent: number }>((v) => saveProgress(v.bookId, v.locator, v.percent), 700));

  // ---- load everything for THIS book id only
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [book, blob, prog] = await Promise.all([getBook(id), getBookBlob(id), getProgress(id)]);
        if (!alive) return;
        if (!book || !blob) { setError('This book could not be found in your library. It may have been removed.'); return; }
        setData({ book, blob, initial: prog?.locator ?? null, hasProgress: !!prog, percent: prog?.percent ?? 0 });
        setPercent(prog?.percent ?? 0);
        setLoc(prog?.locator ?? null);
        void markOpened(id);
        const t = new SessionTracker(id);
        tracker.current = t;
        t.start();
      } catch (e) { if (alive) setError(`Could not open this book: ${(e as Error).message}`); }
    })();
    return () => { alive = false; void tracker.current?.stop(); tracker.current = null; };
  }, [id]);

  const reloadAnns = useCallback(() => { listAnnotations(id).then(setAnns).catch(() => {}); }, [id]);
  useEffect(() => { reloadAnns(); return onDataChange(reloadAnns); }, [reloadAnns]);

  // ---- make sure progress is written when leaving / hiding / closing
  useEffect(() => {
    const s = saver.current;
    const flush = () => { void s.flush(); void tracker.current?.tick(); };
    const vis = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      void s.flush();
    };
  }, []);

  // "Back to where I was": when the reader jumps more than one page/chapter (contents, page box, bookmark, search),
  // remember the spot they left so one tap returns to it. Normal next/previous and listening do not count as a jump.
  const lastLoc = useRef<Locator | null>(null);
  const speakingRef = useRef(false);
  const [returnTo, setReturnTo] = useState<Locator | null>(null);
  const onLocation = useCallback((l: Locator, p: number) => {
    saver.current.schedule({ bookId: id, locator: l, percent: p });
    const u = l.kind === 'pdf' ? l.page : l.spine;
    tracker.current?.visit(u);
    const prev = lastLoc.current;
    if (prev && !speakingRef.current) {
      const pu = prev.kind === 'pdf' ? prev.page : prev.spine;
      if (Math.abs(u - pu) > 1) setReturnTo(prev);
      else if (u === pu) setReturnTo((r) => r); // same page: keep it
    }
    lastLoc.current = l;
    setLoc(l); setPercent(p);
  }, [id]);
  speakingRef.current = !!speaking;
  const goBackToSpot = () => {
    if (!returnTo) return;
    const here = lastLoc.current;
    handle.current?.goTo({ unit: returnTo.kind === 'pdf' ? returnTo.page : returnTo.spine, scroll: returnTo.scroll });
    setReturnTo(here && (here.kind === 'pdf' ? here.page : here.spine) !== (returnTo.kind === 'pdf' ? returnTo.page : returnTo.spine) ? here : null);
  };

  const currentUnit = loc ? (loc.kind === 'pdf' ? loc.page : loc.spine) : data?.book.format === 'pdf' ? 1 : 0;

  // ---- fullscreen + focus mode
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void rootRef.current?.requestFullscreen?.().catch(() => {}); };

  const focus = settings.readingMode === 'focus';
  useEffect(() => {
    if (!focus) { setChrome(true); return; }
    let t: number | undefined;
    const show = () => { setChrome(true); window.clearTimeout(t); t = window.setTimeout(() => setChrome(false), 2600); };
    show();
    const el = rootRef.current;
    el?.addEventListener('pointermove', show); el?.addEventListener('pointerdown', show); document.addEventListener('keydown', show);
    return () => { window.clearTimeout(t); el?.removeEventListener('pointermove', show); el?.removeEventListener('pointerdown', show); document.removeEventListener('keydown', show); };
  }, [focus, data]);

  // ---- annotations
  const create = async (kind: 'highlight' | 'underline' | 'note', color: string, text = '') => {
    if (!sel || !data) return;
    const { anchor, unit } = sel;
    await addAnnotation({ bookId: data.book.id, kind, color, text, quote: anchor.quote, unit, start: anchor.start, end: anchor.end, prefix: anchor.prefix, suffix: anchor.suffix });
    window.getSelection()?.removeAllRanges();
    setSel(null); setNoteDraft(null);
    reloadAnns();
    toast({ text: kind === 'note' ? 'Note saved' : kind === 'highlight' ? 'Highlight saved' : 'Underline saved', kind: 'ok' });
  };

  const addBookmark = async (title: string) => {
    if (!data || !handle.current) return;
    const l = handle.current.currentLocation();
    const unit = l.kind === 'pdf' ? l.page : l.spine;
    await addAnnotation({ bookId: data.book.id, kind: 'bookmark', color: 'blue', text: title.trim(), quote: '', unit, start: null, end: null, prefix: '', suffix: '', scroll: l.scroll });
    setBmModal(null); reloadAnns();
    toast({ text: 'Bookmark saved', kind: 'ok' });
  };

  const goToAnnotation = (a: Annotation) => {
    handle.current?.goTo({ unit: a.unit, scroll: a.kind === 'bookmark' ? a.scroll : undefined, annotationId: a.kind === 'bookmark' ? undefined : a.id });
    if (window.matchMedia('(max-width: 800px)').matches) setPanel(false);
  };

  const markAnn = markPop ? anns.find((a) => a.id === markPop.id) : null;
  const bookmarked = useMemo(() => anns.some((a) => a.kind === 'bookmark' && a.unit === currentUnit), [anns, currentUnit]);

  const leave = async () => { await saver.current.flush(); navigate('/'); };

  if (error) {
    return (
      <div className="reader-msg">
        <Icon name="alert" size={36} /><h2>Can’t open this book</h2><p>{error}</p>
        <button className="btn primary" onClick={() => navigate('/library')}>Back to library</button>
      </div>
    );
  }
  if (!data) return <div className="reader-msg"><div className="spinner" /><p>Opening your book…</p></div>;

  const { book, blob, initial } = data;
  const View = book.format === 'pdf' ? PdfView : EpubView;
  const selPos = sel ? (() => {
    const r = sel.anchor.rect;
    const w = 344;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const top = r.top < 120 ? r.bottom + 12 : r.top - 56;
    return { left, top };
  })() : null;

  return (
    <div ref={rootRef} className={`reader ${panel ? 'with-panel' : ''} ${focus ? 'focus' : ''} ${chrome ? '' : 'chrome-hidden'}`} data-rtheme={settings.readerTheme}>
      <header className="reader-top">
        <button className="icon-btn" onClick={leave} aria-label="Back to dashboard"><Icon name="left" /></button>
        <div className="rt-title"><strong title={book.title}>{book.title}</strong><span>{loc ? handle.current?.unitLabel(currentUnit) ?? '' : ''} · {Math.round(percent)}%</span></div>
        <div className="rt-actions">
          <button className={`icon-btn ${bookmarked ? 'on' : ''}`} onClick={() => setBmModal(handle.current?.unitLabel(currentUnit) ?? '')} aria-label="Add bookmark" title="Add bookmark"><Icon name="bookmark" /></button>
          {book.hasText === false && <button className={`icon-btn ${ocrOpen ? 'on' : ''}`} onClick={() => { setOcrOpen((o) => !o); setTr(null); }} aria-label="Text recognition (OCR)" aria-pressed={ocrOpen} title="Text recognition (OCR)"><Icon name="scan" /></button>}
          <button className={`icon-btn ${tr ? 'on' : ''}`} onClick={() => { setTr((t) => (t ? null : { selection: null })); setOcrOpen(false); }} aria-label="Translate" aria-pressed={!!tr} title="Translate"><Icon name="globe" /></button>
          <button className={`icon-btn ${audio ? 'on' : ''}`} onClick={() => setAudio((a) => !a)} aria-label="Read Aloud" aria-pressed={audio} title="Read Aloud"><Icon name="speaker" /></button>
          <button className={`icon-btn ${panel ? 'on' : ''}`} onClick={() => setPanel((p) => !p)} aria-label="Contents, highlights, notes and bookmarks" aria-pressed={panel} title="Contents & marks"><Icon name="list" /></button>
          <button className={`icon-btn ${showSettings ? 'on' : ''}`} onClick={() => setShowSettings((s) => !s)} aria-label="Reading settings" aria-pressed={showSettings} title="Reading settings"><Icon name="type" /></button>
          {document.fullscreenEnabled && <button className={`icon-btn ${full ? 'on' : ''}`} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title="Full screen"><Icon name="full" /></button>}
        </div>
      </header>
      <div className="reader-progress" aria-hidden="true"><div style={{ width: `${percent}%` }} /></div>

      <div className="reader-main">
        <View ref={handle} book={book} blob={blob} settings={settings} initial={initial} annotations={anns} speaking={speaking}
          onLocation={onLocation} onSelection={setSel}
          onMarkClick={(mid, rect) => { setMarkPop({ id: mid, rect }); setPopNote(null); }}
          onOpenOcr={() => { setOcrOpen(true); setTr(null); }}
          onReady={(i) => setToc(i.toc)} onError={(m) => toast({ text: m, kind: 'error' })} />
        {returnTo && (
          <button className="return-pill" onClick={goBackToSpot} aria-label="Go back to where you were reading">
            <Icon name="left" size={16} /> Back to {handle.current?.unitLabel(returnTo.kind === 'pdf' ? returnTo.page : returnTo.spine) ?? 'where you were'}
          </button>
        )}
        {panel && (
          <SidePanel epub={book.format === 'epub'} toc={toc} currentUnit={currentUnit} annotations={anns} handle={handle}
            onGo={goToAnnotation} onUpdate={(aid, p) => { void updateAnnotation(aid, p).then(reloadAnns); }}
            onDelete={(aid) => { void deleteAnnotation(aid).then(reloadAnns); toast({ text: 'Deleted' }); }} onClose={() => setPanel(false)} />
        )}
      </div>

      {showSettings && <ReaderSettings epub={book.format === 'epub'} settings={settings} update={update} onClose={() => setShowSettings(false)} />}
      {audio && (
        <ReadAloud book={book} handle={handle} displayedUnit={currentUnit} onSpeaking={setSpeaking}
          onShowUnit={(u) => handle.current?.goTo({ unit: u })} onClose={() => { setAudio(false); }} />
      )}

      {ocrOpen && <OcrPanel book={book} unit={currentUnit} total={book.format === 'pdf' ? (handle.current?.unitCount ?? book.units) : 1} first={book.format === 'pdf' ? 1 : 0} onClose={() => setOcrOpen(false)} />}

      {tr && (
        <TranslatePanel book={book} handle={handle} unit={currentUnit} selection={tr.selection} onClose={() => setTr(null)} onListenStart={() => setAudio(false)} />
      )}

      {/* floating selection toolbar */}
      {sel && selPos && (
        <div className="seltool" style={{ left: selPos.left, top: selPos.top }} role="toolbar" aria-label="Mark selected text" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'TEXTAREA') e.preventDefault(); }}>
          {noteDraft === null ? (
            <>
              <ColorDots value={lastColor} onPick={(c) => { setLastColor(c); void create('highlight', c); }} />
              <span className="sep" />
              <button className="icon-btn sm" aria-label="Underline" title="Underline" onClick={() => void create('underline', lastColor)}><Icon name="underline" size={18} /></button>
              <button className="icon-btn sm" aria-label="Add note" title="Add note" onClick={() => setNoteDraft('')}><Icon name="note" size={18} /></button>
              <button className="icon-btn sm" aria-label="Translate selected text" title="Translate" onClick={() => { setOcrOpen(false); setTr({ selection: sel.anchor.quote }); window.getSelection()?.removeAllRanges(); setSel(null); }}><Icon name="globe" size={18} /></button>
              <button className="icon-btn sm" aria-label="Copy text" title="Copy" onClick={() => { void navigator.clipboard?.writeText(sel.anchor.quote); toast({ text: 'Copied' }); }}><Icon name="check" size={18} /></button>
            </>
          ) : (
            <div className="seltool-note">
              <textarea autoFocus rows={3} placeholder="Write your note…" aria-label="Note text" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} />
              <div className="row end">
                <button className="btn ghost sm" onClick={() => setNoteDraft(null)}>Back</button>
                <button className="btn primary sm" onClick={() => void create('note', lastColor, noteDraft.trim())}>Save note</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* popover when tapping an existing mark */}
      {markPop && markAnn && (
        <div className="markpop-back" onMouseDown={() => setMarkPop(null)}>
          <div className="markpop" role="dialog" aria-label="Edit mark" onMouseDown={(e) => e.stopPropagation()}
            style={{ left: Math.max(8, Math.min(window.innerWidth - 308, markPop.rect.left)), top: markPop.rect.bottom + 8 > window.innerHeight - 220 ? Math.max(8, markPop.rect.top - 200) : markPop.rect.bottom + 8 }}>
            <div className="row"><strong className="cap">{markAnn.kind}</strong><span className="grow" /><button className="icon-btn sm" onClick={() => setMarkPop(null)} aria-label="Close"><Icon name="close" size={16} /></button></div>
            <p className="markpop-quote">“{markAnn.quote.slice(0, 140)}{markAnn.quote.length > 140 ? '…' : ''}”</p>
            {markAnn.kind === 'note' && (popNote === null
              ? <p className="ann-note">{markAnn.text || <em className="muted">No text</em>}</p>
              : <textarea autoFocus rows={3} value={popNote} onChange={(e) => setPopNote(e.target.value)} aria-label="Note text" />)}
            <ColorDots value={markAnn.color} onPick={(c) => { void updateAnnotation(markAnn.id, { color: c }).then(reloadAnns); }} />
            <div className="row end">
              {markAnn.kind === 'note' && (popNote === null
                ? <button className="btn ghost sm" onClick={() => setPopNote(markAnn.text)}><Icon name="edit" size={16} /> Edit note</button>
                : <button className="btn primary sm" onClick={() => { void updateAnnotation(markAnn.id, { text: popNote.trim() }).then(reloadAnns); setPopNote(null); }}>Save</button>)}
              <button className="btn danger sm" onClick={() => { void deleteAnnotation(markAnn.id).then(reloadAnns); setMarkPop(null); toast({ text: 'Deleted' }); }}><Icon name="trash" size={16} /> Delete</button>
            </div>
          </div>
        </div>
      )}

      {bmModal !== null && <BookmarkModal initial={bmModal} onSave={addBookmark} onClose={() => setBmModal(null)} />}
    </div>
  );
}

function BookmarkModal({ initial, onSave, onClose }: { initial: string; onSave: (t: string) => void; onClose: () => void }) {
  const [t, setT] = useState(initial);
  return (
    <Modal title="Add bookmark" onClose={onClose} actions={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onSave(t)}>Save bookmark</button></>}>
      <label className="field">Title <span className="muted">(optional)</span>
        <input autoFocus value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onSave(t); }} aria-label="Bookmark title" />
      </label>
    </Modal>
  );
}

export { HIGHLIGHT_COLORS };
