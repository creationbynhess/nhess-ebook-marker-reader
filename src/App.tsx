import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Dashboard } from './pages/Dashboard';
import { Library, UploadButton } from './pages/Library';
import { Stats } from './pages/Stats';
import { SettingsPage, IosHelp, InstallHelp } from './pages/SettingsPage';
import { Reader } from './components/reader/Reader';
import { Icon, Logo, Wordmark } from './components/ui';
import { music } from './lib/music';
import { ToastProvider, SettingsProvider, UploaderProvider, navigate, useInstall, useOfflineStatus, useOnline, useRoute, useSettings, useToast, useUploader } from './state';
import { openDB } from './lib/db';

const NAV = [
  { to: '/', name: 'home', label: 'Home', icon: 'home' },
  { to: '/library', name: 'library', label: 'Library', icon: 'library' },
  { to: '/stats', name: 'stats', label: 'Statistics', icon: 'chart' },
  { to: '/settings', name: 'settings', label: 'Settings', icon: 'settings' },
] as const;

function UploadTray() {
  const { items, clear } = useUploader();
  const busy = items.some((i) => i.state === 'queued' || i.state === 'working');
  const hasError = items.some((i) => i.state === 'error');
  // Auto-dismiss the finished list so it never lingers over the reader controls.
  useEffect(() => {
    if (!items.length || busy) return;
    const t = window.setTimeout(clear, hasError ? 12000 : 5000);
    return () => window.clearTimeout(t);
  }, [items, busy, hasError, clear]);
  if (!items.length) return null;
  const done = items.filter((i) => i.state !== 'queued' && i.state !== 'working').length;
  return (
    <div className="tray" role="status" aria-live="polite">
      <div className="row"><strong>{busy ? `Adding books… ${done}/${items.length}` : 'Upload finished'}</strong><span className="grow" />
        {!busy && <button className="icon-btn sm" onClick={clear} aria-label="Dismiss upload list"><Icon name="close" size={16} /></button>}</div>
      <ul>
        {items.slice(-6).map((i) => (
          <li key={i.key} className={i.state}>
            <span className="tray-ico">{i.state === 'added' ? <Icon name="check" size={16} /> : i.state === 'error' ? <Icon name="alert" size={16} /> : i.state === 'duplicate' ? <Icon name="book" size={16} /> : <span className="spinner sm" />}</span>
            <span className="grow"><b className="ellip">{i.name}</b>
              <small>{i.state === 'queued' ? 'Waiting…' : i.state === 'working' ? `${i.step ?? 'Working'}…` : i.state === 'added' ? 'Added to your library' : i.message}</small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Toasts() {
  const { toasts, dismiss } = useToast();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind ?? 'info'}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span>{t.text}</span>
          {t.action && <button className="btn ghost sm" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
          <button className="icon-btn sm" onClick={() => dismiss(t.id)} aria-label="Dismiss"><Icon name="close" size={14} /></button>
        </div>
      ))}
    </div>
  );
}

/** Online / offline and "saved for offline use" indicator. */
function NetBadge({ online, st }: { online: boolean; st: ReturnType<typeof useOfflineStatus> }) {
  const pct = (d: number, t: number) => (t ? Math.min(100, Math.round((d / t) * 100)) : 0);
  let text: string, tone: 'ok' | 'work' | 'warn' | 'off';
  if (!online) { text = st.app === 'ready' ? 'Offline · app saved' : 'Offline'; tone = 'off'; }
  else if (st.app === 'working') { text = `Saving for offline… ${pct(st.appDone, st.appTotal)}%`; tone = 'work'; }
  else if (st.app === 'ready') {
    text = st.ocr === 'working' ? `Ready offline · reading engine ${pct(st.ocrDone, st.ocrTotal)}%` : 'Ready for offline use'; tone = st.ocr === 'working' ? 'work' : 'ok';
  } else if (st.app === 'partial') { text = 'Some files not saved yet'; tone = 'warn'; }
  else { text = 'Online'; tone = 'ok'; }
  if (st.updateReady && online) text += ' · update ready';
  return <span className={`net-badge ${tone}`} role="status" aria-live="polite" title={text}><i aria-hidden="true" />{text}</span>;
}

function Shell() {
  const route = useRoute();
  const online = useOnline();
  const install = useInstall();
  const { settings, update } = useSettings();
  const { addFiles } = useUploader();
  const { toast } = useToast();
  const [drag, setDrag] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);
  const [installHelp, setInstallHelp] = useState(false);
  const offlineSt = useOfflineStatus();
  const [dbError, setDbError] = useState<string | null>(null);
  const depth = useRef(0);
  const reading = route.name === 'read';
  // welcome music: starts on the first tap, fades out while reading a book, follows the Settings switch
  useEffect(() => { music.init(settings.music, settings.musicVolume); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { music.configure(settings.music, settings.musicVolume); }, [settings.music, settings.musicVolume]);
  useEffect(() => { music.setReading(reading); }, [reading]);

  useEffect(() => { openDB().catch((e) => setDbError(e.message)); }, []);
  // Branded splash: on a cold start keep the animated logo up for ~2s (never on later loads in this session,
  // never with reduced motion), then fade it out.
  useEffect(() => {
    const boot = document.getElementById('boot');
    if (!boot) return;
    const wait = FIRST_LOAD && !REDUCED ? Math.max(0, 2000 - performance.now()) : 0;
    let t2 = 0;
    const t1 = window.setTimeout(() => {
      boot.style.transition = 'opacity .5s ease';
      boot.style.opacity = '0';
      boot.style.pointerEvents = 'none';
      t2 = window.setTimeout(() => boot.remove(), 520);
    }, wait);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, []);
  useEffect(() => { if (!reading) window.scrollTo(0, 0); }, [route.name, reading]);

  // service worker + update notice
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    let reloading = false;
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((reg) => {
      // look for a new version now, whenever the connection comes back, and every 30 minutes while the app stays open
      const check = () => { if (navigator.onLine) void reg.update().catch(() => {}); };
      window.addEventListener('online', check);
      window.setInterval(check, 30 * 60 * 1000);
      check();
      const offer = (w: ServiceWorker) => toast({ text: 'A new version is ready. Your books and notes are safe.', action: { label: 'Update', run: () => { w.postMessage('SKIP_WAITING'); } } });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) return; reloading = true; window.location.reload(); });
  }, [toast]);

  // drag and drop anywhere
  useEffect(() => {
    const has = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); depth.current++; setDrag(true); };
    const over = (e: DragEvent) => { if (has(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (!has(e)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false); };
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault(); depth.current = 0; setDrag(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) addFiles(files); // unsupported types get a clear message from the importer
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, [addFiles, toast]);

  const installBtn = !install.installed && (
    <button className="btn install-btn block" onClick={() => (install.canPrompt ? void install.prompt() : install.isIOS ? setIosHelp(true) : setInstallHelp(true))}
      aria-label={install.canPrompt ? 'Install the app on this device' : 'How to install the app on this device'}>
      <Icon name="install" size={16} /> <span>Install app</span>
    </button>
  );
  const net = <NetBadge online={online} st={offlineSt} />;

  if (dbError) {
    return <div className="reader-msg"><Icon name="alert" size={36} /><h2>Storage is not available</h2><p>{dbError}</p><p className="muted">Private browsing modes and some strict privacy settings block local storage. Open the app in a normal window.</p></div>;
  }

  return (
    <div className={`app ${reading ? 'is-reading' : ''}`}>
      {!reading && (
        <aside className="sidebar">
          <button className="brand" onClick={() => navigate('/')} aria-label="NHESS'S EBOOK MARKER & READER home">
            <Logo size={40} animate="idle" interactive /><span><b>NHESS’S</b><small>EBOOK MARKER &amp; READER</small></span>
          </button>
          <nav aria-label="Main">
            {NAV.map((n) => (
              <button key={n.name} className={`nav-item ${route.name === n.name ? 'on' : ''}`} aria-current={route.name === n.name ? 'page' : undefined} onClick={() => navigate(n.to)}><Icon name={n.icon} /><span>{n.label}</span></button>
            ))}
          </nav>
          <div className="side-foot">
            <UploadButton label="Add books" className="btn primary block" />
            {net}
            {installBtn}
            <MusicButton className="btn ghost sm block" withLabel />
            <button className="btn ghost sm block" onClick={() => update({ theme: settings.theme === 'dark' ? 'light' : 'dark' })} aria-label="Toggle light and dark mode"><Icon name={settings.theme === 'dark' ? 'sun' : 'moon'} size={16} /> {settings.theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
          </div>
        </aside>
      )}

      {!reading && (
        <header className="mobile-brand">
          <button onClick={() => navigate('/')} aria-label="NHESS'S EBOOK MARKER & READER home"><Wordmark size={36} /></button>
          <div className="mb-right">{net}
            {!install.installed && <button className="icon-btn mb-install" onClick={() => (install.canPrompt ? void install.prompt() : install.isIOS ? setIosHelp(true) : setInstallHelp(true))} aria-label="Install app" title="Install app"><Icon name="install" size={18} /></button>}
            <MusicButton className="icon-btn mb-music" /></div>
        </header>
      )}

      <main className="main" id="main">
        {!online && !reading && <div className="offline-pill" role="status"><Icon name="wifiOff" size={16} /> You are offline. Your saved books and notes still work.</div>}
        {online && false}
        {route.name === 'home' && <Dashboard />}
        {route.name === 'library' && <Library />}
        {route.name === 'stats' && <Stats />}
        {route.name === 'settings' && <SettingsPage />}
        {route.name === 'read' && <Reader key={route.id} id={route.id} openAudio={route.audio} />}
      </main>

      {!reading && (
        <nav className="tabbar" aria-label="Main">
          {NAV.map((n) => (
            <button key={n.name} className={`tab-item ${route.name === n.name ? 'on' : ''}`} aria-current={route.name === n.name ? 'page' : undefined} onClick={() => navigate(n.to)}><Icon name={n.icon} /><span>{n.label}</span></button>
          ))}
        </nav>
      )}

      {reading && !online && <div className="offline-dot" title="Offline" role="status" aria-label="Offline"><Icon name="wifiOff" size={14} /></div>}
      <UploadTray />
      <Toasts />
      {drag && <div className="dropzone" aria-hidden="true"><div><Icon name="upload" size={44} /><h2>Drop your books here</h2><p>They will be added to your library</p></div></div>}
      {iosHelp && <IosHelp onClose={() => setIosHelp(false)} />}
      {installHelp && <InstallHelp onClose={() => setInstallHelp(false)} />}
    </div>
  );
}

const FIRST_LOAD = (() => {
  try { const seen = sessionStorage.getItem('nhess.booted') === '1'; sessionStorage.setItem('nhess.booted', '1'); return !seen; } catch { return false; }
})();
const REDUCED = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function MusicButton({ className, withLabel }: { className: string; withLabel?: boolean }) {
  const { settings, update } = useSettings();
  useSyncExternalStore(music.subscribe, () => music.target() + (music.waiting ? 0.5 : 0), () => 0);
  const on = settings.music;
  return (
    <button className={`${className} music-btn ${on && music.waiting ? 'waiting' : ''}`} aria-pressed={on} aria-label={on ? 'Turn welcome music off' : 'Turn welcome music on'} title={on ? 'Music on (tap to turn off)' : 'Music off'}
      onClick={() => update({ music: !on })}>
      <Icon name={on ? 'music' : 'musicOff'} size={16} />{withLabel && <span>{on ? 'Music on' : 'Music off'}</span>}
    </button>
  );
}

export default function App() {
  return (
    <SettingsProvider><ToastProvider><UploaderProvider><Shell /></UploaderProvider></ToastProvider></SettingsProvider>
  );
}
