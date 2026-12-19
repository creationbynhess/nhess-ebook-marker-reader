import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AudioProgress, Book } from '../../lib/types';
import { DebouncedSaver, getAudioProgress, saveAudioProgress } from '../../lib/library';
import { SpeechEngine, getRankedVoices, speechSupported, splitPassages, whenVoicesReady, type EngineState, type VoiceInfo } from '../../lib/speech';
import { ocr } from '../../lib/ocr/service';
import { useOcrVersion } from '../../lib/ocr/useOcr';
import { useOnline, useSettings } from '../../state';
import { Icon } from '../ui';
import type { ReaderHandle } from './types';

/**
 * Read Aloud keeps its OWN position (audioProgress store). Listening never moves the normal
 * reading marker and reading never moves the listening marker.
 */
export function ReadAloud({ book, handle, displayedUnit, onSpeaking, onShowUnit, onClose }: {
  book: Book;
  handle: React.RefObject<ReaderHandle | null>;
  displayedUnit: number;
  onSpeaking: (s: { unit: number; text: string | null } | null) => void;
  onShowUnit: (unit: number) => void;
  onClose: () => void;
}) {
  const { settings, update } = useSettings();
  const first = book.format === 'pdf' ? 1 : 0;
  const lastUnit = () => first + (handle.current?.unitCount ?? book.units) - 1;
  const supported = speechSupported();
  useOcrVersion();
  const noText = false; // every format can be read aloud; scanned pages and pictures are recognized first

  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [status, setStatus] = useState<EngineState>('idle');
  const [saved, setSaved] = useState<AudioProgress | null>(null);
  const [unit, setUnit] = useState<number | null>(null);
  const [idx, setIdx] = useState(0);
  const [count, setCount] = useState(0);
  const [now, setNow] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unitRef = useRef<number>(first);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const voicesRef = useRef<VoiceInfo[]>([]);
  voicesRef.current = voices;
  const onSpeakingRef = useRef(onSpeaking);
  onSpeakingRef.current = onSpeaking;
  const saver = useRef(new DebouncedSaver<{ bookId: string; unit: number; passage: number }>((v) => saveAudioProgress(v.bookId, v.unit, v.passage), 500));
  const engineRef = useRef<SpeechEngine | null>(null);

  useEffect(() => whenVoicesReady(() => setVoices(getRankedVoices())), []);
  useEffect(() => { getAudioProgress(book.id).then((p) => setSaved(p ?? null)); }, [book.id]);

  const pickVoice = useCallback((): SpeechSynthesisVoice | null => {
    const list = voicesRef.current;
    const want = settingsRef.current.voiceURI;
    const chosen = want ? list.find((v) => v.voice.voiceURI === want) : undefined;
    if (chosen) return chosen.voice;
    return list.find((v) => v.suggested)?.voice ?? list.find((v) => v.score > 0)?.voice ?? null;
  }, []);

  const loadUnit = useCallback(async (u: number, startPassage: number, anchor?: string): Promise<boolean> => {
    let text = await handle.current?.getUnitText(u);
    // a picture (JPG/PNG/WEBP) has no text until it is recognized: do that first, then read it
    if (!text?.trim() && book.hasText === false && book.format === 'epub') {
      const r = await ocr.ensure(book.id, 0, settingsRef.current.ocrLang);
      if (!r) throw new Error(ocr.errorFor(book.id, 0) ?? ocr.engineError ?? 'Text recognition failed for this picture.');
      for (let i = 0; i < 24 && !text?.trim(); i++) { await new Promise((res) => setTimeout(res, 250)); text = await handle.current?.getUnitText(u); }
    }
    const passages = splitPassages(text ?? '');
    if (!passages.length) return false;
    // start where the person clicked or selected: find the passage holding that text
    if (anchor) {
      const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
      for (const n of [60, 30, 14]) {
        const a = norm(anchor).slice(0, n); if (a.length < 6) break;
        const at = passages.findIndex((x) => norm(x).includes(a));
        if (at >= 0) { startPassage = at; break; }
      }
    }
    unitRef.current = u;
    setUnit(u);
    // keep the screen on the page being read, so it turns by itself while the audio continues
    if (u !== displayedRef.current) { displayedRef.current = u; onShowUnitRef.current(u); }
    setCount(passages.length);
    engineRef.current!.load(passages, startPassage);
    return true;
  }, [handle]);

  const startFrom = useCallback(async (u: number, passage: number, anchor?: string) => {
    setError(null);
    setBusy(true);
    try {
      for (let k = u, tries = 0; k <= lastUnit() && tries < 60; k++, tries++) {
        if (await loadUnit(k, k === u ? passage : 0, k === u ? anchor : undefined)) { engineRef.current!.play(); return; }
      }
      setError('No readable text was found from this point on.');
    } catch (e) { setError((e as Error).message || 'Could not get the text of this page.'); }
    finally { setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadUnit]);

  // engine (created once)
  useEffect(() => {
    const eng = new SpeechEngine({
      getVoice: pickVoice,
      getRate: () => settingsRef.current.speechRate,
      getVolume: () => settingsRef.current.volume,
      onPassage: (i, text) => {
        setIdx(i); setNow(text);
        onSpeakingRef.current({ unit: unitRef.current, text });
        saver.current.schedule({ bookId: book.id, unit: unitRef.current, passage: i });
      },
      onFinished: () => {
        const u = unitRef.current;
        if (u < lastUnit()) void startFrom(u + 1, 0);
        else { onSpeakingRef.current(null); setNow(''); }
      },
      onState: (s) => { setStatus(s); if (s === 'idle' && !busyRef.current) { /* keep highlight cleared by stop() */ } },
      onError: (m) => setError(m),
    });
    engineRef.current = eng;
    const s = saver.current;
    return () => { eng.destroy(); void s.flush().then(() => saveAudioIfAny()); onSpeakingRef.current(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);
  const displayedRef = useRef(displayedUnit);
  const onShowUnitRef = useRef(onShowUnit);
  onShowUnitRef.current = onShowUnit;
  displayedRef.current = displayedUnit;
  const busyRef = useRef(false);
  busyRef.current = busy;
  const saveAudioIfAny = () => {};

  // voice or speed changes take effect immediately
  useEffect(() => { engineRef.current?.refresh(); }, [settings.voiceURI, settings.speechRate, settings.volume]);

  // where the person last clicked or selected text in the book (not in this box)
  const pointRef = useRef<{ unit: number; text: string } | null>(null);
  const [hasPoint, setHasPoint] = useState(false);
  useEffect(() => {
    const onUp = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest('.ra, button, a, input, select, textarea, header, nav')) return;
      const sel = window.getSelection();
      let text = sel && !sel.isCollapsed ? sel.toString() : '';
      if (!text) {
        const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
        let node: Node | null = null, off = 0;
        if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); if (r) { node = r.startContainer; off = r.startOffset; } }
        else if (d.caretPositionFromPoint) { const c = d.caretPositionFromPoint(e.clientX, e.clientY); if (c) { node = c.offsetNode; off = c.offset; } }
        if (node?.nodeType === 3) { const full = node.textContent ?? ''; text = full.slice(off); if (text.trim().length < 12) text = full; }
      }
      text = text.trim();
      if (text.length < 4) return;
      pointRef.current = { unit: displayedRef.current, text: text.slice(0, 120) }; setHasPoint(true);
    };
    document.addEventListener('pointerup', onUp);
    return () => document.removeEventListener('pointerup', onUp);
  }, []);
  const readFromPoint = () => {
    const pt = pointRef.current; if (!pt) return;
    pointRef.current = null; setHasPoint(false);
    engineRef.current?.stop();
    void startFrom(pt.unit, 0, pt.text);
  };

  const play = () => {
    if (status === 'paused') { engineRef.current!.resume(); return; }
    if (pointRef.current && pointRef.current.unit === displayedUnit) { readFromPoint(); return; }
    if (saved) void startFrom(saved.unit, saved.passage);
    else void startFrom(displayedUnit, 0);
  };
  const playFromHere = () => { engineRef.current?.stop(); void startFrom(displayedUnit, 0); };
  const pause = () => engineRef.current?.pause();
  const stop = async () => {
    engineRef.current?.stop();
    onSpeaking(null);
    await saver.current.flush();
    setSaved(await getAudioProgress(book.id) ?? null);
  };
  const next = async () => {
    if (!engineRef.current) return;
    if (unit == null) { play(); return; }
    if (!engineRef.current.next() && unit < lastUnit()) { engineRef.current.stop(); await startFrom(unit + 1, 0); }
  };
  const prev = async () => {
    if (!engineRef.current) return;
    if (unit == null) return;
    if (!engineRef.current.prev() && unit > first) {
      engineRef.current.stop();
      for (let k = unit - 1; k >= first; k--) { if (await loadUnit(k, 1e9)) { engineRef.current.play(); break; } }
    }
  };

  // keep the "saved position" label fresh while playing
  const label = (u: number) => handle.current?.unitLabel(u) ?? `Section ${u + 1}`;
  // full position: "Chapter 3 of 12 · Title" or "Page 5 of 80"
  const where = (u: number) => { const n = handle.current?.unitCount ?? book.units; const t = label(u); return book.format === 'pdf' ? `Page ${u} of ${n}` : `Chapter ${u - first + 1} of ${n}${t && !/^Chapter \d+$/.test(t) ? ` · ${t}` : ''}`; };
  const live = unit != null ? { unit, passage: idx } : saved ? { unit: saved.unit, passage: saved.passage } : null;

  const groups = useMemo(() => {
    const sug = voices.filter((v) => v.suggested);
    const en = voices.filter((v) => !v.suggested && v.score >= 0);
    const other = voices.filter((v) => !v.suggested && v.score < 0);
    return { sug, en, other };
  }, [voices]);
  const selected = settings.voiceURI ?? groups.sug[0]?.voice.voiceURI ?? '';
  // offline check: voices with localService are installed on the device and keep working without internet
  const online = useOnline();
  const selVoice = voices.find((v) => v.voice.voiceURI === selected) ?? voices.find((v) => v.voice.default);
  const offlineVoices = voices.filter((v) => v.local);
  const needsNet = !!selVoice && !selVoice.local;
  const opt = (v: VoiceInfo) => (
    <option key={v.voice.voiceURI} value={v.voice.voiceURI}>{v.voice.name} ({v.voice.lang}){v.local ? '' : ' · needs internet'}</option>
  );

  // ---- movable box: drag the title bar so the text underneath stays readable
  const POS_KEY = 'nhess.ra.pos';
  const boxRef = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => { try { const v = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : { x: 0, y: 0 }; } catch { return { x: 0, y: 0 }; } });
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('nhess.ra.mini') === '1'; } catch { return false; } });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ px: number; py: number; x0: number; y0: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);
  useEffect(() => { try { localStorage.setItem('nhess.ra.mini', mini ? '1' : '0'); } catch { /* storage may be blocked */ } }, [mini]);
  /** Allowed offsets so the box always stays fully inside the reading area. */
  const bounds = useCallback((cur: { x: number; y: number }) => {
    const el = boxRef.current, par = el?.offsetParent as HTMLElement | null;
    if (!el || !par) return null;
    const r = el.getBoundingClientRect(), p = par.getBoundingClientRect();
    return { minX: cur.x + p.left - r.left, maxX: cur.x + p.right - r.right, minY: cur.y + p.top - r.top, maxY: cur.y + p.bottom - r.bottom };
  }, []);
  const place = useCallback((n: { x: number; y: number }, save = true) => {
    setPos(n);
    if (save) try { localStorage.setItem(POS_KEY, JSON.stringify(n)); } catch { /* storage may be blocked */ }
  }, []);
  const dragStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const b = bounds(pos); if (!b) return;
    drag.current = { px: e.clientX, py: e.clientY, x0: pos.x, y0: pos.y, ...b };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const dragMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, Math.min(lo, hi)), Math.max(lo, hi));
    place({ x: clamp(d.x0 + e.clientX - d.px, d.minX, d.maxX), y: clamp(d.y0 + e.clientY - d.py, d.minY, d.maxY) }, false);
  };
  const dragEnd = () => { if (!drag.current) return; drag.current = null; setDragging(false); place(pos); };
  const dragKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 80 : 24; const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return; e.preventDefault();
    const b = bounds(pos); if (!b) return;
    place({ x: Math.min(Math.max(pos.x + d[0], Math.min(b.minX, b.maxX)), Math.max(b.minX, b.maxX)), y: Math.min(Math.max(pos.y + d[1], Math.min(b.minY, b.maxY)), Math.max(b.minY, b.maxY)) });
  };
  // keep the box on screen when the window is resized or the phone is rotated
  useEffect(() => {
    const fix = () => { const b = bounds(pos); if (!b) return; const x = Math.min(Math.max(pos.x, Math.min(b.minX, b.maxX)), Math.max(b.minX, b.maxX)), y = Math.min(Math.max(pos.y, Math.min(b.minY, b.maxY)), Math.max(b.minY, b.maxY)); if (x !== pos.x || y !== pos.y) place({ x, y }); };
    fix(); window.addEventListener('resize', fix); return () => window.removeEventListener('resize', fix);
  }, [bounds, pos, place]);

  return (
    <section ref={boxRef} className={`ra${mini ? ' mini' : ''}${dragging ? ' dragging' : ''}`} aria-label="Read Aloud" style={{ ['--dx' as string]: `${pos.x}px`, ['--dy' as string]: `${pos.y}px` }}>
      <div className="ra-head">
        <div className="ra-title ra-grip" tabIndex={0} role="button" aria-label="Move the Read Aloud box. Drag it, or use the arrow keys. Double-click to put it back."
          title="Drag to move" onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}
          onDoubleClick={() => place({ x: 0, y: 0 })} onKeyDown={dragKey}>
          <Icon name="grip" size={18} /><span className="ra-orb" data-on={status === 'playing'} /><h2>Read Aloud</h2>
        </div>
        <div className="row">
          <button className="icon-btn" onClick={() => setMini((m) => !m)} aria-label={mini ? 'Show all Read Aloud settings' : 'Make the Read Aloud box smaller'} aria-pressed={mini} title={mini ? 'Expand' : 'Make smaller'}><Icon name={mini ? 'expand' : 'minimize'} /></button>
          <button className="icon-btn" onClick={onClose} aria-label="Close Read Aloud"><Icon name="close" /></button>
        </div>
      </div>

      {!supported && <div className="banner warn"><Icon name="alert" size={18} /><span>This browser does not support speech. Try Chrome, Edge, Safari or Firefox.</span></div>}
      {!online && needsNet && (
        <div className="banner warn" role="status"><Icon name="alert" size={18} /><span>You are offline and “{selVoice?.voice.name}” needs internet, so it may stay silent.{offlineVoices[0] ? <> Pick a voice marked without “needs internet”, for example “{offlineVoices[0].voice.name}”.</> : <> No voice on this device works offline; install one in your device’s speech settings.</>}</span></div>
      )}
      {error && <div className="banner error" role="alert"><Icon name="alert" size={18} /><span>{error}</span></div>}

      <div className="ra-now" aria-live="polite">
        {busy && !now ? <p className="muted"><span className="spinner sm" /> Getting the text ready. Scanned pages and pictures are recognized first, which can take a few seconds.</p> : now ? <p>{now}</p> : <p className="muted">Press play to start listening. The passage being read appears here and is highlighted in the book.</p>}
      </div>

      <div className="ra-meta">
        <span>{live ? `${where(live.unit)}${count && unit != null ? ` · passage ${idx + 1} of ${count}` : ` · passage ${live.passage + 1}`}` : 'Not started'}</span>
        <span className="chip" title="Your normal reading position is separate">Listening marker</span>
      </div>

      <div className="ra-controls">
        <button className="icon-btn lg" onClick={prev} aria-label="Previous passage" disabled={!supported || noText}><Icon name="prev" /></button>
        {status === 'playing'
          ? <button className="play-btn" onClick={pause} aria-label="Pause"><Icon name="pause" size={26} /></button>
          : <button className="play-btn" onClick={play} aria-label={status === 'paused' ? 'Resume' : 'Play'} disabled={!supported || noText || busy}><Icon name="play" size={26} /></button>}
        <button className="icon-btn lg" onClick={stop} aria-label="Stop" disabled={status === 'idle' && unit == null}><Icon name="stop" /></button>
        <button className="icon-btn lg" onClick={next} aria-label="Next passage" disabled={!supported || noText}><Icon name="next" /></button>
      </div>

      <div className="ra-actions">
        {hasPoint && <button className="btn sm" onClick={readFromPoint} disabled={noText || busy}>Read from my cursor / selection</button>}
        {saved && <button className="btn ghost sm" onClick={() => onShowUnit(saved.unit)}>Show {label(saved.unit)}</button>}
        {saved && saved.unit !== displayedUnit && <button className="btn ghost sm" onClick={playFromHere} disabled={noText}>Listen from {label(displayedUnit)}</button>}
        {!saved && <span className="muted sm">Starts from {label(displayedUnit)}</span>}
      </div>

      <div className="ra-fields">
        <label>Voice
          <select value={selected} onChange={(e) => update({ voiceURI: e.target.value })} aria-label="Voice">
            {groups.sug.length > 0 && <optgroup label="Suggested – warm, natural female voices">{groups.sug.map(opt)}</optgroup>}
            {groups.en.length > 0 && <optgroup label="Other English voices">{groups.en.map(opt)}</optgroup>}
            {groups.other.length > 0 && <optgroup label="All other voices">{groups.other.map(opt)}</optgroup>}
            {voices.length === 0 && <option value="">Default system voice</option>}
          </select>
        </label>
        <label>Speed <b>{settings.speechRate.toFixed(2)}×</b>
          <input type="range" min={0.6} max={1.6} step={0.05} value={settings.speechRate} onChange={(e) => update({ speechRate: parseFloat(e.target.value) })} aria-label="Reading speed" />
        </label>
        <label>Volume <b>{Math.round(settings.volume * 100)}%</b>
          <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => update({ volume: parseFloat(e.target.value) })} aria-label="Volume" />
        </label>
      </div>
      <p className="muted sm">Voices come from your device and browser, so the choice varies. {voices.length ? `${offlineVoices.length} of ${voices.length} voices work without internet on this device; the others say “needs internet”.` : 'Voices that say “needs internet” will not work offline.'}</p>
    </section>
  );
}
