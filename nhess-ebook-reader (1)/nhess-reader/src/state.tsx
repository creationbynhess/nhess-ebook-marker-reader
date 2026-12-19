import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Book, Settings } from './lib/types';
import { DEFAULT_SETTINGS } from './lib/types';
import { importFile, listBooks, loadSettings, saveSettings } from './lib/library';
import { onDataChange, requestPersistence } from './lib/db';

// ---------------------------------------------------------------- hash router
export type Route =
  | { name: 'home' } | { name: 'library' } | { name: 'stats' } | { name: 'settings' }
  | { name: 'read'; id: string; audio: boolean };

export function parseHash(h: string): Route {
  const p = h.replace(/^#\/?/, '').split('?')[0].split('/');
  if (p[0] === 'library') return { name: 'library' };
  if (p[0] === 'stats') return { name: 'stats' };
  if (p[0] === 'settings') return { name: 'settings' };
  if (p[0] === 'read' && p[1]) return { name: 'read', id: decodeURIComponent(p[1]), audio: h.includes('audio=1') };
  return { name: 'home' };
}
export const navigate = (to: string) => { window.location.hash = to; };

export function useRoute(): Route {
  const [r, setR] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const f = () => setR(parseHash(window.location.hash));
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return r;
}

// ---------------------------------------------------------------- settings
interface SettingsCtx { settings: Settings; update: (p: Partial<Settings>) => void; ready: boolean }
const SettingsContext = createContext<SettingsCtx>({ settings: DEFAULT_SETTINGS, update: () => {}, ready: false });
export const useSettings = () => useContext(SettingsContext);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(() => {
    let theme: Settings['theme'] = 'dark';
    try { const t = localStorage.getItem('nhess-theme'); if (t === 'light' || t === 'dark') theme = t; } catch { /* ignore */ }
    return { ...DEFAULT_SETTINGS, theme };
  });
  const [ready, setReady] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => { loadSettings().then((s) => setSettings(s)).catch(() => {}).finally(() => setReady(true)); }, []);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);
  const update = useCallback((p: Partial<Settings>) => {
    setSettings((cur) => {
      const next = { ...cur, ...p };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void saveSettings(next), 300);
      return next;
    });
  }, []);
  const value = useMemo(() => ({ settings, update, ready }), [settings, update, ready]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

// ---------------------------------------------------------------- books
export function useBooks() {
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    listBooks().then((b) => { setBooks(b); setError(null); }).catch((e) => setError(String(e?.message ?? e))).finally(() => setLoading(false));
  }, []);
  useEffect(() => { refresh(); return onDataChange(refresh); }, [refresh]);
  return { books, loading, error, refresh };
}

// ---------------------------------------------------------------- uploader (queue; never replaces a book)
export interface UploadItem { key: number; name: string; state: 'queued' | 'working' | 'added' | 'duplicate' | 'error'; step?: string; message?: string }
interface UploaderCtx { items: UploadItem[]; addFiles: (files: FileList | File[]) => void; clear: () => void }
const UploaderContext = createContext<UploaderCtx>({ items: [], addFiles: () => {}, clear: () => {} });
export const useUploader = () => useContext(UploaderContext);

export function UploaderProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const queue = useRef<{ key: number; file: File }[]>([]);
  const running = useRef(false);
  const counter = useRef(0);
  const patch = (key: number, p: Partial<UploadItem>) => setItems((l) => l.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (queue.current.length) {
      const { key, file } = queue.current.shift()!;
      patch(key, { state: 'working', step: 'Starting' });
      const r = await importFile(file, (step) => patch(key, { step }));
      if (r.status === 'added') patch(key, { state: 'added', message: r.book.title });
      else if (r.status === 'duplicate') patch(key, { state: 'duplicate', message: `Already in your library as “${r.existing.title}”` });
      else patch(key, { state: 'error', message: r.message });
    }
    running.current = false;
    void requestPersistence();
  }, []);

  const addFiles = useCallback((files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length) return;
    const added: UploadItem[] = arr.map((f) => ({ key: ++counter.current, name: f.name, state: 'queued' }));
    arr.forEach((file, i) => queue.current.push({ key: added[i].key, file }));
    setItems((l) => [...l, ...added]);
    void pump();
  }, [pump]);

  const clear = useCallback(() => setItems((l) => l.filter((i) => i.state === 'queued' || i.state === 'working')), []);
  const value = useMemo(() => ({ items, addFiles, clear }), [items, addFiles, clear]);
  return <UploaderContext.Provider value={value}>{children}</UploaderContext.Provider>;
}

// ---------------------------------------------------------------- PWA install + online status
interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
export function useInstall() {
  const [evt, setEvt] = useState<BIPEvent | null>(null);
  const [installed, setInstalled] = useState(() => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
  useEffect(() => {
    const a = (e: Event) => { e.preventDefault(); setEvt(e as BIPEvent); };
    const b = () => { setInstalled(true); setEvt(null); };
    window.addEventListener('beforeinstallprompt', a);
    window.addEventListener('appinstalled', b);
    return () => { window.removeEventListener('beforeinstallprompt', a); window.removeEventListener('appinstalled', b); };
  }, []);
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return {
    installed, isIOS, canPrompt: !!evt,
    prompt: async () => { if (!evt) return; await evt.prompt(); await evt.userChoice.catch(() => {}); setEvt(null); },
  };
}

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false);
    window.addEventListener('online', a); window.addEventListener('offline', b);
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b); };
  }, []);
  return on;
}

// ---------------------------------------------------------------- offline-readiness (reported by the service worker)
export interface OfflineStatus {
  /** unknown = no service worker (preview, http, private window); working = saving files; ready = the app opens without internet */
  app: 'unknown' | 'working' | 'ready' | 'partial';
  appDone: number; appTotal: number;
  ocr: 'none' | 'working' | 'ready' | 'partial';
  ocrDone: number; ocrTotal: number;
  /** a new version has been saved and is waiting for the person to press Update */
  updateReady: boolean;
}
const EMPTY_STATUS: OfflineStatus = { app: 'unknown', appDone: 0, appTotal: 0, ocr: 'none', ocrDone: 0, ocrTotal: 0, updateReady: false };
export function useOfflineStatus(): OfflineStatus & { retryOcr: () => void } {
  const [st, setSt] = useState<OfflineStatus>(EMPTY_STATUS);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.type !== 'nhess-sw') return;
      setSt((p) => {
        if (d.phase === 'shell') return { ...p, app: d.state === 'working' ? 'working' : d.state === 'ready' ? 'ready' : 'partial', appDone: d.done, appTotal: d.total };
        if (d.phase === 'ocr') return { ...p, ocr: d.state, ocrDone: d.done, ocrTotal: d.total };
        if (d.phase === 'status') return {
          ...p,
          app: d.shell.total && d.shell.done >= d.shell.total ? 'ready' : d.shell.done ? 'partial' : p.app,
          appDone: d.shell.done, appTotal: d.shell.total,
          ocr: !d.ocr.total ? 'none' : d.ocr.done >= d.ocr.total ? 'ready' : p.ocr === 'working' ? 'working' : 'partial', ocrDone: d.ocr.done, ocrTotal: d.ocr.total,
        };
        return p;
      });
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    const ask = () => { const sw = navigator.serviceWorker.controller; if (sw) sw.postMessage('GET_STATUS'); };
    ask();
    navigator.serviceWorker.ready.then((reg) => { reg.active?.postMessage('GET_STATUS'); }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', ask);
    const waiting = () => navigator.serviceWorker.getRegistration().then((r) => setSt((p) => ({ ...p, updateReady: !!r?.waiting })));
    const t = window.setInterval(waiting, 5000); void waiting();
    return () => { navigator.serviceWorker.removeEventListener('message', onMsg); navigator.serviceWorker.removeEventListener('controllerchange', ask); window.clearInterval(t); };
  }, []);
  return { ...st, retryOcr: () => { navigator.serviceWorker?.controller?.postMessage('PREFETCH_OCR'); } };
}

// ---------------------------------------------------------------- toasts
export interface Toast { id: number; text: string; kind?: 'info' | 'error' | 'ok'; action?: { label: string; run: () => void } }
interface ToastCtx { toast: (t: Omit<Toast, 'id'>) => void; toasts: Toast[]; dismiss: (id: number) => void }
const ToastContext = createContext<ToastCtx>({ toast: () => {}, toasts: [], dismiss: () => {} });
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const n = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((l) => l.filter((t) => t.id !== id)), []);
  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++n.current;
    setToasts((l) => [...l, { ...t, id }]);
    if (!t.action) window.setTimeout(() => dismiss(id), 4500);
  }, [dismiss]);
  const value = useMemo(() => ({ toast, toasts, dismiss }), [toast, toasts, dismiss]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}
