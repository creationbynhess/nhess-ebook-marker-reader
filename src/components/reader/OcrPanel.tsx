import { useState } from 'react';
import type { Book } from '../../lib/types';
import { ocr } from '../../lib/ocr/service';
import { useOcrVersion } from '../../lib/ocr/useOcr';
import { LOW_CONFIDENCE, OCR_LANGS } from '../../lib/ocr/types';
import { useSettings } from '../../state';
import { Icon } from '../ui';

const level = (c: number) => (c >= 85 ? { name: 'High', cls: 'ok' } : c >= LOW_CONFIDENCE ? { name: 'Medium', cls: 'mid' } : { name: 'Low', cls: 'low' });

/**
 * Text recognition (OCR) for scanned PDFs and photographed pages. Everything runs on this device.
 * Never pretends to be perfect: shows a confidence level and lets the reader correct uncertain words.
 */
export function OcrPanel({ book, unit, total, first, onClose }: { book: Book; unit: number; total: number; first: number; onClose: () => void }) {
  useOcrVersion();
  const { settings, update } = useSettings();
  const [confirmClear, setConfirmClear] = useState(false);
  const lang = settings.ocrLang;
  const page = ocr.get(book.id, unit);
  const busy = ocr.isBusy(book.id, unit);
  const err = ocr.errorFor(book.id, unit);
  const batch = ocr.batch && ocr.batch.bookId === book.id ? ocr.batch : null;
  const all = ocr.all(book.id);
  const unitName = book.format === 'pdf' ? 'page' : 'image';
  const lv = page ? level(page.conf) : null;
  const uncertain = page ? page.words.map((w, i) => ({ w, i })).filter((x) => x.w.c < LOW_CONFIDENCE).slice(0, 40) : [];
  const failedPages = batch ? batch.failed : 0;

  return (
    <aside className="tr ocrp" role="dialog" aria-label="Text recognition" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <header className="tr-head">
        <Icon name="scan" size={20} />
        <strong>Text recognition (OCR)</strong>
        <span className="grow" />
        <button className="icon-btn sm" onClick={onClose} aria-label="Close text recognition"><Icon name="close" size={18} /></button>
      </header>

      <div className="tr-body">
        <p className="muted sm">Scanned pages are pictures, so the app reads the letters from them on this device. Nothing is uploaded and your original file is never changed. OCR is not perfect: check anything marked uncertain.</p>

        <div className="grid2">
          <label>Language of the book
            <select value={lang} onChange={(e) => update({ ocrLang: e.target.value })} aria-label="OCR language">
              {OCR_LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={settings.ocrAuto} onChange={(e) => update({ ocrAuto: e.target.checked })} /> Recognize pages automatically as I read</label>
        </div>

        <section className="ocr-card" aria-live="polite">
          <h3>This {unitName}{book.format === 'pdf' ? ` (${unit})` : ''}</h3>
          {busy && <p role="status"><span className="spinner sm" /> Recognizing text…</p>}
          {!busy && page && lv && (
            <>
              <p><span className={`ocr-badge ${lv.cls}`}>{lv.name} confidence · {page.conf}%</span> {page.words.length} words{page.edited ? ' · corrected by you' : ''}</p>
              {page.words.length === 0 && <p className="muted sm">No text was found. The {unitName} may be blank, a picture, or too faint to read.</p>}
              {page.steps.length > 0 && <p className="muted sm">Image clean-up: {page.steps.join(', ')}.</p>}
            </>
          )}
          {!busy && !page && !err && <p className="muted">Not recognized yet.</p>}
          {err && <div className="banner warn" role="alert"><Icon name="alert" size={18} /><span>{err}</span></div>}
          <div className="row wrap">
            <button className="btn primary sm" disabled={busy} onClick={() => void ocr.ensure(book.id, unit, lang, { force: !!page })}>
              {page ? 'Recognize again' : err ? 'Retry' : `Recognize this ${unitName}`}
            </button>
          </div>
        </section>

        {total > 1 && (
          <section className="ocr-card">
            <h3>Whole book</h3>
            <p className="muted sm">{all.length} of {total} pages recognized.</p>
            {batch?.running && (
              <>
                <div className="ocr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={batch.total} aria-valuenow={batch.done} aria-label="OCR progress"><i style={{ width: `${(batch.done / batch.total) * 100}%` }} /></div>
                <p className="muted sm">Page {batch.current ?? '…'} · {batch.done}/{batch.total} done</p>
              </>
            )}
            <div className="row wrap">
              {batch?.running
                ? <button className="btn ghost sm" onClick={() => ocr.stopBatch()}>Stop</button>
                : <button className="btn primary sm" onClick={() => void ocr.runAll(book.id, total, first, lang)}>Recognize all pages</button>}
              {!batch?.running && failedPages > 0 && <button className="btn ghost sm" onClick={() => void ocr.runAll(book.id, total, first, lang, { retryFailed: true })}>Retry {failedPages} failed</button>}
            </div>
            {!batch?.running && batch && batch.done > 0 && <p className="muted sm">Finished{batch.failed ? `, ${batch.failed} page(s) could not be read` : ''}.</p>}
          </section>
        )}

        {ocr.engineError && <div className="banner warn" role="alert"><Icon name="alert" size={18} /><span>{ocr.engineError}</span></div>}

        {page && uncertain.length > 0 && (
          <section className="ocr-card">
            <h3>Check uncertain words ({uncertain.length}{page.words.filter((w) => w.c < LOW_CONFIDENCE).length > 40 ? '+' : ''})</h3>
            <p className="muted sm">These words were hard to read. Fix any that are wrong and press Enter.</p>
            <ul className="ocr-words">
              {uncertain.map(({ w, i }) => (
                <li key={`${unit}-${i}-${w.t}`}>
                  <input defaultValue={w.t} aria-label={`Correct word ${w.t}`} spellCheck={false}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    onBlur={(e) => { if (e.target.value.trim() && e.target.value !== w.t) void ocr.correctWord(book.id, unit, i, e.target.value); }} />
                  <span className="muted sm">{w.c}%</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {all.length > 0 && (
          <div className="row wrap">
            {confirmClear
              ? <><span className="sm">Delete all recognized text for this book?</span><button className="btn danger sm" onClick={() => { void ocr.clearBook(book.id); setConfirmClear(false); }}>Delete</button><button className="btn ghost sm" onClick={() => setConfirmClear(false)}>Cancel</button></>
              : <button className="btn ghost sm" onClick={() => setConfirmClear(true)}>Delete recognized text</button>}
          </div>
        )}
      </div>
    </aside>
  );
}
