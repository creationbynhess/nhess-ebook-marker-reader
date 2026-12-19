import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS } from '../lib/types';
import { clearEverything, onDataChange, repairIntegrity, requestPersistence, storageInfo, type StorageInfo } from '../lib/db';
import { removeBook } from '../lib/library';
import { formatLabel } from '../lib/convert';
import { exportBackup, importBackup, type RestoreReport } from '../lib/backup';
import { getRankedVoices, speechSupported, whenVoicesReady, type VoiceInfo } from '../lib/speech';
import { LANGS, FREE_DAILY_LIMIT, EMAIL_DAILY_LIMIT, usedToday } from '../lib/translate';
import { Confirm, Icon, Modal, ProgressBar, fmtBytes, fmtDate } from '../components/ui';
import { READER_THEMES } from '../components/reader/ReaderSettings';
import { useBooks, useInstall, useOfflineStatus, useOnline, useSettings, useToast } from '../state';
import type { Book } from '../lib/types';

export function SettingsPage() {
  const { settings, update } = useSettings();
  const { books } = useBooks();
  const { toast } = useToast();
  const install = useInstall();
  const off = useOfflineStatus();
  const online = useOnline();
  const [installHelp, setInstallHelp] = useState(false);
  // is the app itself saved on this device for offline use? (service worker active + its cache filled)
  const [offline, setOffline] = useState<'checking' | 'ready' | 'not'>('checking');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        const keys = (await caches.keys()).filter((k) => k.startsWith('nhess-shell-'));
        if (alive) setOffline(reg?.active && keys.length ? 'ready' : 'not');
      } catch { if (alive) setOffline('not'); }
    })();
    return () => { alive = false; };
  }, []);
  const [info, setInfo] = useState<StorageInfo>({ usage: null, quota: null, persisted: null });
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [exp, setExp] = useState<{ pct: number; label: string } | null>(null);
  const [imp, setImp] = useState<{ pct: number; label: string } | null>(null);
  const [report, setReport] = useState<RestoreReport | null>(null);
  const [impError, setImpError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Book | null>(null);
  const [clearing, setClearing] = useState(false);
  const [typed, setTyped] = useState('');
  const [iosHelp, setIosHelp] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const l = () => storageInfo().then(setInfo); l(); return onDataChange(l); }, []);
  useEffect(() => whenVoicesReady(() => setVoices(getRankedVoices())), []);

  const ratio = info.usage != null && info.quota ? info.usage / info.quota : null;
  const remaining = info.usage != null && info.quota != null ? info.quota - info.usage : null;
  const low = ratio != null && (ratio > 0.8 || (remaining != null && remaining < 200 * 1024 * 1024));

  const doExport = async () => {
    setExp({ pct: 0, label: 'Starting' });
    try {
      const blob = await exportBackup((pct, label) => setExp({ pct, label }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nhess-reader-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      toast({ text: `Backup created (${fmtBytes(blob.size)})`, kind: 'ok' });
    } catch (e) { toast({ text: `Backup failed: ${(e as Error).message}`, kind: 'error' }); }
    setExp(null);
  };

  const doImport = async (file: File) => {
    setImp({ pct: 0, label: 'Starting' }); setImpError(null); setReport(null);
    try { setReport(await importBackup(file, (pct, label) => setImp({ pct, label }))); }
    catch (e) { setImpError((e as Error).message); }
    setImp(null);
  };

  return (
    <section className="page narrow" aria-labelledby="set-h">
      <header className="page-head"><div><h1 id="set-h">Settings</h1><p className="muted">Everything is saved on this device.</p></div></header>

      <div className="card pad s-sec">
        <h2>Appearance</h2>
        <div className="seg" role="group" aria-label="App theme">
          <button className={settings.theme === 'dark' ? 'on' : ''} onClick={() => update({ theme: 'dark' })}><Icon name="moon" size={16} /> Dark</button>
          <button className={settings.theme === 'light' ? 'on' : ''} onClick={() => update({ theme: 'light' })}><Icon name="sun" size={16} /> Light</button>
        </div>
      </div>

      <div className="card pad s-sec">
        <h2>Reading preferences</h2>
        <label className="field">Default font size (EPUB) <b>{settings.fontSize}%</b><input type="range" min={70} max={220} step={5} value={settings.fontSize} onChange={(e) => update({ fontSize: +e.target.value })} aria-label="Default font size" /></label>
        <label className="field">Default line spacing <b>{settings.lineHeight.toFixed(2)}</b><input type="range" min={1.2} max={2.4} step={0.05} value={settings.lineHeight} onChange={(e) => update({ lineHeight: +e.target.value })} aria-label="Default line spacing" /></label>
        <div className="field">Default reading theme
          <div className="rs-themes">{READER_THEMES.map((t) => <button key={t.id} className={`rs-theme ${settings.readerTheme === t.id ? 'on' : ''}`} style={{ background: t.bg, color: t.fg }} onClick={() => update({ readerTheme: t.id })} aria-pressed={settings.readerTheme === t.id}>Aa<small>{t.label}</small></button>)}</div>
        </div>
        <div className="field">Default reading mode
          <div className="seg"><button className={settings.readingMode === 'standard' ? 'on' : ''} onClick={() => update({ readingMode: 'standard' })}>Standard</button><button className={settings.readingMode === 'focus' ? 'on' : ''} onClick={() => update({ readingMode: 'focus' })}>Focus (auto-hide toolbars)</button></div>
        </div>
      </div>

      <div className="card pad s-sec">
        <h2>Read Aloud</h2>
        {!speechSupported() ? <p className="muted">This browser does not support speech synthesis.</p> : (
          <>
            <label className="field">Default voice
              <select value={settings.voiceURI ?? ''} onChange={(e) => update({ voiceURI: e.target.value || null })} aria-label="Default voice">
                <option value="">Automatic (best natural female English voice)</option>
                {voices.map((v) => <option key={v.voice.voiceURI} value={v.voice.voiceURI}>{v.suggested ? '★ ' : ''}{v.voice.name} ({v.voice.lang})</option>)}
              </select>
            </label>
            <label className="field">Default speed <b>{settings.speechRate.toFixed(2)}×</b><input type="range" min={0.6} max={1.6} step={0.05} value={settings.speechRate} onChange={(e) => update({ speechRate: +e.target.value })} aria-label="Default speech speed" /></label>
            <label className="field">Volume <b>{Math.round(settings.volume * 100)}%</b><input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => update({ volume: +e.target.value })} aria-label="Default volume" /></label>
            <button className="btn ghost sm" onClick={() => {
              const u = new SpeechSynthesisUtterance('Hello! This is how your book will sound when I read it aloud.');
              const v = voices.find((x) => x.voice.voiceURI === settings.voiceURI)?.voice ?? voices.find((x) => x.suggested)?.voice;
              if (v) { u.voice = v; u.lang = v.lang; }
              u.rate = settings.speechRate; u.volume = settings.volume; u.pitch = 1.04;
              window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
            }}><Icon name="speaker" size={16} /> Test voice</button>
            <p className="muted sm">Voices come from your device and browser, so they differ between Windows, Mac, Android and iPhone. Some voices need internet; offline only installed voices work.</p>
          </>
        )}
      </div>

      <div className="card pad s-sec" id="music">
        <h2>Welcome music</h2>
        <p className="muted">A calm, original piece made inside your browser (no files, no internet). It starts when you first tap the screen, fades out while you read a book, and stops while a voice is speaking.</p>
        <label className="check"><input type="checkbox" checked={settings.music} onChange={(e) => update({ music: e.target.checked })} /> Play music when the app is open</label>
        <label className="field">Volume <b>{Math.round(settings.musicVolume * 100)}%</b>
          <input type="range" min={0.05} max={1} step={0.05} value={settings.musicVolume} disabled={!settings.music} onChange={(e) => update({ musicVolume: Number(e.target.value) })} aria-label="Music volume" />
        </label>
      </div>

      <div className="card pad s-sec" id="translation">
        <h2>Translation</h2>
        <div className="grid2">
          <label className="field">Book language (from)
            <select value={settings.translateFrom} onChange={(e) => update({ translateFrom: e.target.value })} aria-label="Default book language">
              {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </label>
          <label className="field">Translate into
            <select value={settings.translateTo} onChange={(e) => update({ translateTo: e.target.value })} aria-label="Default translation language">
              {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </label>
        </div>
        <label className="check"><input type="checkbox" checked={settings.translateConsent} onChange={(e) => update({ translateConsent: e.target.checked })} /> Allow online translation</label>
        <label className="field">Email for a higher free limit <span className="muted">(optional)</span>
          <input type="email" placeholder="you@example.com" value={settings.translateEmail} onChange={(e) => update({ translateEmail: e.target.value })} aria-label="Optional email for a higher translation limit" />
        </label>
        <p className="muted sm">Translating uses the free MyMemory service. Only the text you choose to translate (and your email, if you add one) is sent to it; your books and notes stay on this device. It needs internet and allows about {FREE_DAILY_LIMIT.toLocaleString()} characters a day, or {EMAIL_DAILY_LIMIT.toLocaleString()} with an email. Used today on this device: about {usedToday().toLocaleString()}. Translations are machine-made and can be imperfect.</p>
      </div>

      <div className="card pad s-sec" id="storage">
        <h2>Storage</h2>
        {info.usage != null && info.quota ? (
          <>
            <div className="kv"><span>Used by this app</span><b>{fmtBytes(info.usage)}</b></div>
            <div className="kv"><span>Estimated space left</span><b>{fmtBytes(remaining)}</b></div>
            <ProgressBar value={(ratio ?? 0) * 100} label="Storage used" />
            {low && <div className="banner warn"><Icon name="alert" size={18} /><span>Storage is getting low. Remove books you no longer need or free up space on your device.</span></div>}
          </>
        ) : <p className="muted">This browser does not report storage usage.</p>}
        <div className="kv"><span>Protected from automatic cleanup</span><b>{info.persisted == null ? 'Unknown' : info.persisted ? 'Yes' : 'No'}</b></div>
        {info.persisted === false && <button className="btn ghost sm" onClick={async () => { const ok = await requestPersistence(); toast({ text: ok ? 'Storage protected' : 'Your browser did not grant protection. Keep a backup to be safe.' }); setInfo(await storageInfo()); }}>Ask browser to protect my data</button>}
        <p className="muted sm">Storage is limited by your browser and device, not unlimited. Clearing browser or site data can permanently remove your books and notes, so export a backup regularly.</p>
        <h3>Manage books</h3>
        {books.length === 0 ? <p className="muted">No books stored.</p> : (
          <ul className="manage">
            {[...books].sort((a, b) => b.size - a.size).map((b) => (
              <li key={b.id}><span className="grow ellip"><b>{b.title}</b><small>{formatLabel(b)} · {fmtBytes(b.size)} · added {fmtDate(b.addedAt)}</small></span>
                <button className="icon-btn sm" aria-label={`Remove ${b.title}`} onClick={() => setRemoving(b)}><Icon name="trash" size={18} /></button></li>
            ))}
          </ul>
        )}
      </div>

      <div className="card pad s-sec" id="backup">
        <h2>Backup &amp; Restore</h2>
        <p>A backup is one ZIP file with your original books, reading positions, listening positions, highlights, underlines, notes, bookmarks, statistics and settings.</p>
        <div className="row gap wrap">
          <button className="btn primary" onClick={doExport} disabled={!!exp || books.length === 0}><Icon name="download" size={18} /> Export backup</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()} disabled={!!imp}><Icon name="upload" size={18} /> Import backup</button>
          <input ref={fileRef} hidden type="file" accept=".zip,application/zip" aria-label="Choose a backup file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); e.target.value = ''; }} />
        </div>
        {exp && <div className="prog-line"><ProgressBar value={exp.pct} /><small>{exp.label}… {exp.pct}%</small></div>}
        {imp && <div className="prog-line"><ProgressBar value={imp.pct} /><small>{imp.label}… {imp.pct}%</small></div>}
        {impError && <div className="banner error" role="alert"><Icon name="alert" size={18} /><span>{impError}</span></div>}
        {report && (
          <div className="banner ok" role="status"><Icon name="check" size={18} />
            <span><b>Restore finished.</b> {report.addedBooks.length} book(s) added
              {report.duplicateBooks.length ? `, ${report.duplicateBooks.length} already in your library (kept as they are, missing notes merged)` : ''}.
              {` ${report.annotationsAdded} highlight/note/bookmark entries restored.`}
              {report.errors.length > 0 && <> Problems: {report.errors.join(' ')}</>}</span></div>
        )}
        <details>
          <summary>How to move your library to another device</summary>
          <ol>
            <li>On the old device open Settings → Backup &amp; Restore and press <b>Export backup</b>.</li>
            <li>Copy the ZIP file to the new device (USB, cloud drive, email to yourself…).</li>
            <li>On the new device open this app, go to Settings → Backup &amp; Restore and press <b>Import backup</b>.</li>
            <li>Choose the ZIP. Your books, positions and notes appear. Existing books are never overwritten.</li>
          </ol>
        </details>
        <p className="muted sm">Large libraries make large files and need free memory while the ZIP is created or read. If a very big backup fails, export in smaller batches by removing nothing and trying again on a device with more memory.</p>
      </div>

      <div className="card pad s-sec">
        <h2>Install &amp; offline</h2>
        {install.installed ? <p><Icon name="check" size={16} /> You are using the installed app.</p> : install.canPrompt
          ? <button className="btn primary" onClick={() => void install.prompt()}><Icon name="install" size={18} /> Install app</button>
          : install.isIOS ? <button className="btn primary" onClick={() => setIosHelp(true)}><Icon name="install" size={18} /> How to install on iPhone / iPad</button>
          : <button className="btn primary" onClick={() => setInstallHelp(true)}><Icon name="install" size={18} /> How to install</button>}
        <p role="status">{offline === 'ready' ? <><Icon name="check" size={16} /> Saved on this device: the app opens without internet.</> : offline === 'checking' ? 'Checking offline status…' : <span className="muted">Not saved for offline yet. Stay online a few seconds on the deployed site (https) and reopen this page.</span>}</p>
        {off.app === 'working' && <p role="status" className="muted sm">Saving the app for offline use… {off.appTotal ? Math.round((off.appDone / off.appTotal) * 100) : 0}%</p>}
        {off.ocrTotal > 0 && <p role="status" className="sm">{off.ocr === 'ready' ? <><Icon name="check" size={16} /> Scanned-page reading (OCR) engine and English/Filipino language data are saved for offline use.</>
          : off.ocr === 'working' ? <>Saving the scanned-page reading engine… {Math.round((off.ocrDone / off.ocrTotal) * 100)}% (about 20 MB, once).</>
          : <span className="muted">The scanned-page reading engine is not fully saved yet ({off.ocrDone}/{off.ocrTotal} files). Stay online and <button className="link-btn" onClick={off.retryOcr}>try again</button>.</span>}</p>}
        {off.updateReady && online && <p role="status" className="sm"><Icon name="check" size={16} /> A new version is ready. Your books, bookmarks, highlights and progress stay as they are. Use the Update button in the message at the bottom of the screen.</p>}
        <p className="muted sm">After the first visit finishes loading, the app and your stored books open without internet. Updates only replace the app’s own files, never your books or notes.</p>
        <button className="btn ghost sm" onClick={async () => { const n = await repairIntegrity(); toast({ text: n ? `Cleaned ${n} orphaned record(s)` : 'Everything looks consistent', kind: 'ok' }); }}>Check data integrity</button>
      </div>

      <div className="card pad s-sec danger-zone">
        <h2>Clear local data</h2>
        <p>Permanently deletes every book, reading position, highlight, note, bookmark, statistic and setting stored by this app on this device.</p>
        <button className="btn danger" onClick={() => { setTyped(''); setClearing(true); }}><Icon name="trash" size={18} /> Clear all local data…</button>
      </div>

      {removing && (
        <Confirm title={`Remove “${removing.title}”?`} danger confirmLabel="Remove book" onCancel={() => setRemoving(null)} onConfirm={async () => { const b = removing; setRemoving(null); await removeBook(b.id); toast({ text: `“${b.title}” removed` }); }}>
          <p>This also deletes its reading progress, listening position, highlights, underlines, notes, bookmarks and history from this device, unless you have backed them up.</p>
        </Confirm>
      )}
      {clearing && (
        <Modal title="Clear all local data?" onClose={() => setClearing(false)} actions={<><button className="btn ghost" onClick={() => setClearing(false)}>Cancel</button>
          <button className="btn danger" disabled={typed !== 'DELETE'} onClick={async () => { await clearEverything(); try { localStorage.removeItem('nhess-theme'); } catch { /* */ } update(DEFAULT_SETTINGS); setClearing(false); window.location.hash = '/'; window.location.reload(); }}>Delete everything</button></>}>
          <p>This will <b>permanently delete {books.length} book(s)</b> and all reading progress, listening positions, highlights, underlines, notes, bookmarks, statistics and settings on this device. It cannot be undone.</p>
          <p>Export a backup first if you might need your data.</p>
          <label className="field">Type <b>DELETE</b> to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type DELETE to confirm" autoComplete="off" /></label>
        </Modal>
      )}
      {iosHelp && <IosHelp onClose={() => setIosHelp(false)} />}
      {installHelp && <InstallHelp onClose={() => setInstallHelp(false)} />}
    </section>
  );
}

export function IosHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Install on iPhone or iPad" onClose={onClose} actions={<button className="btn primary" onClick={onClose}>Got it</button>}>
      <ol className="steps">
        <li>Open this page in <b>Safari</b> (installing is not available from other iOS browsers’ in-app views).</li>
        <li>Tap the <b>Share</b> button (square with an arrow) at the bottom or top of the screen.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b>. Open the app from your Home Screen icon.</li>
      </ol>
      <p className="muted sm">Your books and notes are stored in Safari’s storage for this app. Export a backup now and then; iOS can clear website data for apps you do not use for a long time.</p>
    </Modal>
  );
}

export function InstallHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Install this app" onClose={onClose} actions={<button className="btn primary" onClick={onClose}>Got it</button>}>
      <p>Your browser did not offer one-tap install yet. Use the steps for your device:</p>
      <ul className="steps">
        <li><b>Android (Chrome, Edge, Samsung Internet):</b> open the browser menu (⋮) and tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
        <li><b>Windows, Mac, Linux (Chrome or Edge):</b> click the install icon at the right end of the address bar, or open the menu → <b>Install NHESS’S EBOOK MARKER &amp; READER</b>.</li>
        <li><b>iPhone or iPad (Safari):</b> tap <b>Share</b> → <b>Add to Home Screen</b> → <b>Add</b>.</li>
        <li><b>Safari on Mac:</b> File → <b>Add to Dock</b>. <b>Firefox on a computer</b> cannot install web apps; it still works offline in a normal tab.</li>
      </ul>
      <p className="muted sm">Installing needs the deployed https address (for example your GitHub Pages link), not a file opened from your computer. Visit it once with internet so it can save itself.</p>
    </Modal>
  );
}
