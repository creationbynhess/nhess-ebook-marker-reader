import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from '../../lib/types';
import { SpeechEngine, speechSupported, whenVoicesReady } from '../../lib/speech';
import {
  EMAIL_DAILY_LIMIT, FREE_DAILY_LIMIT, LANGS, TranslateError, googleTranslateUrl, langByCode, translateText, usedToday, voicesFor,
  type Pair,
} from '../../lib/translate';
import { useSettings, useToast } from '../../state';
import { Icon } from '../ui';
import type { ReaderHandle } from './types';

type Mode = 'selection' | 'page';
interface Failure { kind: TranslateError['kind'] | 'empty'; message: string }

/**
 * Translate what the book says. Two sources: the text you selected, or the whole page / chapter you are on.
 * Online translation (MyMemory, free, no key): the text being translated is sent to that service, so the
 * first use asks for consent. Whole pages are translated only when you press the button, to protect the
 * small free daily limit.
 */
export function TranslatePanel({ book, handle, unit, selection, onClose, onListenStart }: {
  book: Book;
  handle: React.RefObject<ReaderHandle | null>;
  unit: number;
  selection: string | null;
  onClose: () => void;
  onListenStart: () => void;
}) {
  const { settings, update } = useSettings();
  const { toast } = useToast();
  const [mode, setMode] = useState<Mode>(selection ? 'selection' : 'page');
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [total, setTotal] = useState(0);
  const [working, setWorking] = useState(false);
  const [fail, setFail] = useState<Failure | null>(null);
  const [pageText, setPageText] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(true);
  const [listening, setListening] = useState(false);
  const [voiceCount, setVoiceCount] = useState(0);
  const [emailDraft, setEmailDraft] = useState(settings.translateEmail);
  const [, bump] = useState(0);

  const abort = useRef<AbortController | null>(null);
  const engine = useRef<SpeechEngine | null>(null);
  const from = settings.translateFrom;
  const to = settings.translateTo;
  const toLang = langByCode(to);
  const email = settings.translateEmail.trim() || undefined;
  const limit = email ? EMAIL_DAILY_LIMIT : FREE_DAILY_LIMIT;
  const unitName = book.format === 'pdf' ? 'page' : 'chapter';

  // a new selection from the reader switches the panel to it
  useEffect(() => { if (selection) { setMode('selection'); } }, [selection]);

  const stopListening = useCallback(() => { engine.current?.destroy(); engine.current = null; setListening(false); }, []);
  useEffect(() => () => { abort.current?.abort(); stopListening(); }, [stopListening]);
  useEffect(() => whenVoicesReady(() => setVoiceCount(voicesFor(toLang).length)), [toLang]);

  // text of the current page / chapter (cheap, local)
  useEffect(() => {
    let alive = true;
    setPageText(null);
    void handle.current?.getUnitText(unit).then((t) => { if (alive) setPageText((t ?? '').trim()); }).catch(() => { if (alive) setPageText(''); });
    return () => { alive = false; };
  }, [handle, unit]);

  const source = mode === 'selection' ? (selection ?? '') : (pageText ?? '');
  const noText = mode === 'page' && pageText === '' && book.hasText === false;

  const reset = useCallback(() => { abort.current?.abort(); stopListening(); setPairs([]); setTotal(0); setFail(null); setWorking(false); }, [stopListening]);

  const run = useCallback(async () => {
    if (!source.trim()) { setFail({ kind: 'empty', message: mode === 'page' ? `There is no readable text on this ${unitName}.` : 'Select some text in the book first.' }); return; }
    reset();
    const ac = new AbortController();
    abort.current = ac;
    setWorking(true);
    try {
      await translateText(source, from, to, email, (p, t) => { setPairs(p); setTotal(t); }, ac.signal);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      const te = e instanceof TranslateError ? e : new TranslateError('failed', (e as Error).message || 'Translation failed.');
      setFail({ kind: te.kind, message: te.message });
    } finally {
      if (abort.current === ac) setWorking(false);
      bump((n) => n + 1);
    }
  }, [source, from, to, email, mode, unitName, reset]);

  // switching source or language clears the old result (declared BEFORE the auto-translate effect below)
  const lastAuto = useRef('');
  useEffect(() => { reset(); lastAuto.current = ''; }, [mode, from, to, unit, reset]);

  // selections are short, so translate them right away once the user has agreed; pages wait for the button
  useEffect(() => {
    if (mode !== 'selection' || !selection || !settings.translateConsent) return;
    const k = `${selection}|${from}|${to}`;
    if (lastAuto.current === k) return;
    lastAuto.current = k;
    void run();
  }, [mode, selection, from, to, settings.translateConsent, run]);

  const translation = useMemo(() => pairs.map((p) => p.out).join('\n\n'), [pairs]);

  const listen = () => {
    if (listening) { stopListening(); return; }
    const voice = voicesFor(toLang)[0];
    if (!voice || !pairs.length) return;
    onListenStart(); // Read Aloud and the translation must not talk over each other
    const eng = new SpeechEngine({
      getVoice: () => voice, getRate: () => settings.speechRate, getVolume: () => settings.volume,
      onPassage: () => {}, onFinished: () => { setListening(false); }, onState: (s) => setListening(s === 'playing'),
      onError: (m) => { setListening(false); toast({ text: m, kind: 'error' }); },
    });
    engine.current = eng;
    eng.load(pairs.map((p) => p.out), 0);
    eng.play(0);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(translation); toast({ text: 'Translation copied', kind: 'ok' }); }
    catch { toast({ text: 'Copy is blocked here. Select the text and copy it manually.', kind: 'error' }); }
  };

  const used = usedToday();
  const pageChars = (pageText ?? '').length;
  const consent = settings.translateConsent;
  const done = !working && pairs.length > 0 && !fail;
  const canListen = speechSupported() && voiceCount > 0 && pairs.length > 0;

  return (
    <aside className="tr" role="dialog" aria-label="Translate" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <header className="tr-head">
        <Icon name="globe" size={20} />
        <strong>Translate</strong>
        <span className="grow" />
        <button className="icon-btn sm" onClick={onClose} aria-label="Close translator"><Icon name="close" size={18} /></button>
      </header>

      <div className="tr-langs">
        <label className="sr-only" htmlFor="tr-from">Translate from</label>
        <select id="tr-from" value={from} onChange={(e) => update({ translateFrom: e.target.value })} aria-label="Translate from">
          {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
        <button className="icon-btn sm" aria-label="Swap languages" title="Swap languages" onClick={() => update({ translateFrom: to, translateTo: from })}><Icon name="swap" size={18} /></button>
        <label className="sr-only" htmlFor="tr-to">Translate to</label>
        <select id="tr-to" value={to} onChange={(e) => update({ translateTo: e.target.value })} aria-label="Translate to">
          {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </div>

      <div className="seg tr-mode" role="tablist" aria-label="What to translate">
        <button role="tab" aria-selected={mode === 'selection'} className={mode === 'selection' ? 'on' : ''} disabled={!selection} onClick={() => setMode('selection')}>Selected text</button>
        <button role="tab" aria-selected={mode === 'page'} className={mode === 'page' ? 'on' : ''} onClick={() => setMode('page')}>This {unitName}</button>
      </div>

      <div className="tr-body">
        {!consent ? (
          <div className="tr-consent">
            <h3>Online translation</h3>
            <p>To translate, the text you choose is sent to <b>MyMemory</b>, a free translation service (or, if that is unavailable, Google’s free web translate). Your books, notes and everything else stay on this device, and nothing is sent until you press the button.</p>
            <div className="row">
              <button className="btn primary" onClick={() => update({ translateConsent: true })}>Allow translation</button>
              <button className="btn ghost" onClick={onClose}>Not now</button>
            </div>
          </div>
        ) : (
          <>
            {mode === 'selection' && !selection && <p className="muted">Select a sentence in the book, then tap the <Icon name="globe" size={14} /> button that appears.</p>}

            {mode === 'selection' && selection && pairs.length === 0 && !working && !fail && <p className="tr-quote">“{selection.slice(0, 240)}{selection.length > 240 ? '…' : ''}”</p>}

            {mode === 'page' && !working && pairs.length === 0 && !fail && (
              noText
                ? <div className="banner warn"><Icon name="alert" size={18} /><span>This looks like a scanned page without selectable text. Use the text recognition (OCR) button in the top bar to read it first.</span></div>
                : (
                  <div className="tr-page">
                    <p>{pageText == null ? 'Reading the page…' : pageChars ? <>This {unitName} has about <b>{pageChars.toLocaleString()}</b> characters.</> : <>There is no readable text on this {unitName}.</>}</p>
                    <button className="btn primary" disabled={!pageChars || !consent} onClick={() => void run()}><Icon name="globe" size={18} /> Translate this {unitName} to {toLang.name.split(' ')[0]}</button>
                  </div>
                )
            )}

            {working && <div className="tr-progress" role="status"><div className="spinner sm" /> Translating{total ? ` ${pairs.length}/${total}` : '…'}</div>}

            {pairs.length > 0 && (
              <div className="tr-out" lang={toLang.speech[0]}>
                {pairs.map((p, i) => (
                  <div key={i} className="tr-pair">
                    <p className="tr-t">{p.out}</p>
                    {showOriginal && <p className="tr-s" lang={from}>{p.src}</p>}
                  </div>
                ))}
              </div>
            )}

            {fail && (
              <div className={`banner ${fail.kind === 'empty' ? '' : 'warn'}`} role="alert">
                <Icon name="alert" size={18} />
                <div>
                  <p>{fail.message}</p>
                  {fail.kind === 'quota' && (
                    <form className="tr-email" onSubmit={(e) => { e.preventDefault(); update({ translateEmail: emailDraft.trim() }); setFail(null); toast({ text: 'Saved. Press translate again.' }); }}>
                      <label htmlFor="tr-email">Optional: add your email to raise the free limit to {EMAIL_DAILY_LIMIT.toLocaleString()} characters a day. It is sent only to MyMemory.</label>
                      <div className="row"><input id="tr-email" type="email" placeholder="you@example.com" value={emailDraft} onChange={(e) => setEmailDraft(e.target.value)} /><button className="btn ghost sm" type="submit">Save</button></div>
                    </form>
                  )}
                  {(fail.kind === 'blocked' || fail.kind === 'quota' || fail.kind === 'failed') && source && (
                    <a className="btn ghost sm" href={googleTranslateUrl(source, from, to)} target="_blank" rel="noopener noreferrer">Open in Google Translate</a>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {consent && (
        <footer className="tr-foot">
          {done && (
            <div className="row wrap">
              <button className="btn ghost sm" onClick={() => void copy()}><Icon name="copy" size={16} /> Copy</button>
              <button className="btn ghost sm" onClick={listen} disabled={!canListen} aria-pressed={listening} title={canListen ? 'Listen to the translation' : `No ${toLang.name.split(' ')[0]} voice is installed on this device`}>
                <Icon name={listening ? 'stop' : 'speaker'} size={16} /> {listening ? 'Stop' : 'Listen'}
              </button>
              <label className="tr-check"><input type="checkbox" checked={showOriginal} onChange={(e) => setShowOriginal(e.target.checked)} /> Show original</label>
            </div>
          )}
          {done && !canListen && speechSupported() && <p className="muted sm">Listen needs a {toLang.name.split(' ')[0]} voice on your device (for example Windows: Settings → Time &amp; language → Speech; Android: Google Speech Services).</p>}
          <p className="muted sm">Machine translation, so it can be imperfect. Used today on this device: about {used.toLocaleString()} of {limit.toLocaleString()} free characters.</p>
        </footer>
      )}
    </aside>
  );
}
