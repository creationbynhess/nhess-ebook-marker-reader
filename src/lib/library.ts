import type { Annotation, AnnotationKind, AudioProgress, Book, BookStatus, Locator, Progress, Session, Settings } from './types';
import { DEFAULT_SETTINGS } from './types';
import { deleteBookData, get, getAll, getAllByIndex, notifyChange, openDB, put, transact, friendlyError } from './db';
import { Epub } from './epub';
import { SOURCE_EXTENSIONS, checkSource, extOf, unsupportedReason, type SourceKind } from './convert';
import { closePdf, detectText, openPdf, renderCover } from './pdf';

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

// ---------------------------------------------------------------- hashing
async function sha256(buf: ArrayBuffer, file: File): Promise<string> {
  try {
    const d = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `weak-${file.size}-${file.name}-${file.lastModified}`; // insecure context fallback
  }
}

// ---------------------------------------------------------------- import
export type ImportResult =
  | { status: 'added'; book: Book }
  | { status: 'duplicate'; existing: Book; fileName: string }
  | { status: 'error'; fileName: string; message: string };

function sniff(buf: ArrayBuffer): 'pdf' | 'zip' | null {
  const b = new Uint8Array(buf.slice(0, 1024));
  const head = String.fromCharCode(...b.slice(0, 5));
  if (head.startsWith('%PDF-')) return 'pdf';
  // some PDFs have junk before the header, allow it within the first KB
  if (String.fromCharCode(...b).includes('%PDF-')) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'zip';
  return null;
}

async function shrinkImage(blob: Blob, width = 360): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, width / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return (await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82))) ?? blob;
  } catch { return blob; }
}

export async function importFile(file: File, onStep?: (label: string) => void): Promise<ImportResult> {
  const fileName = file.name;
  try {
    const lower = fileName.toLowerCase();
    const ext = extOf(lower);
    const source: SourceKind | undefined = SOURCE_EXTENSIONS[ext];
    const wanted = ext === 'pdf' ? 'pdf' : ext === 'epub' || source ? 'epub' : null;
    if (!wanted) return { status: 'error', fileName, message: unsupportedReason(ext) ?? 'Unsupported file type. Please choose PDF, EPUB, TXT, DOCX, RTF, HTML, Markdown or an image (JPG, PNG, WEBP).' };
    if (file.size === 0) return { status: 'error', fileName, message: 'The file is empty.' };

    onStep?.('Reading file');
    const buf = await file.arrayBuffer();
    const kind = sniff(buf);
    if (source) {
      const bad = checkSource(source, buf);
      if (bad) return { status: 'error', fileName, message: bad };
    } else if ((wanted === 'pdf' && kind !== 'pdf') || (wanted === 'epub' && kind !== 'zip')) {
      return { status: 'error', fileName, message: 'This file looks damaged or is not a real ' + wanted.toUpperCase() + '.' };
    }

    onStep?.('Checking for duplicates');
    const hash = await sha256(buf, file);
    const dupes = await getAllByIndex<Book>('books', 'hash', hash);
    if (dupes.length) return { status: 'duplicate', existing: dupes[0], fileName };

    let title = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').trim();
    let author = '';
    let units = 0;
    let hasText: boolean | null = true;
    let cover: Blob | undefined;
    const blob = new Blob([buf], { type: file.type || (wanted === 'pdf' ? 'application/pdf' : source ? 'application/octet-stream' : 'application/epub+zip') });

    onStep?.('Reading book details');
    if (wanted === 'pdf') {
      const doc = await openPdf(blob);
      try {
        units = doc.numPages;
        const meta = await doc.getMetadata().catch(() => null);
        const info = (meta?.info ?? {}) as Record<string, unknown>;
        if (typeof info.Title === 'string' && info.Title.trim().length > 1) title = info.Title.trim();
        if (typeof info.Author === 'string') author = info.Author.trim();
        hasText = await detectText(doc);
        cover = await renderCover(doc);
      } finally { await closePdf(doc); }
    } else {
      const epub = await Epub.openAny(blob, source, fileName);
      try {
        if (source === 'image') hasText = false;
        units = epub.spine.length;
        if (epub.title) title = epub.title;
        author = epub.author;
        const c = await epub.coverBlob();
        if (c) cover = await shrinkImage(c);
        else if (source === 'image') cover = await shrinkImage(blob);
      } finally { epub.dispose(); }
    }

    const book: Book = {
      id: uid(), title, author, format: wanted, fileName, size: file.size, hash,
      addedAt: Date.now(), lastOpenedAt: null, units, percent: 0, status: 'not-started',
      completedAt: null, hasText, hasCover: !!cover,
      ...(source ? { source } : {}),
    };

    onStep?.('Saving to your library');
    await transact(['books', 'files', 'covers'], (s) => {
      s('books').add(book); // add (not put): can never overwrite an existing book
      s('files').add({ bookId: book.id, blob });
      if (cover) s('covers').add({ bookId: book.id, blob: cover });
    });
    notifyChange();
    return { status: 'added', book };
  } catch (e) {
    const err = friendlyError(e);
    return { status: 'error', fileName, message: err.message.includes('storage') ? err.message : `Could not read this file (${err.message}).` };
  }
}

// ---------------------------------------------------------------- queries
export const listBooks = () => getAll<Book>('books');
export const getBook = (id: string) => get<Book>('books', id);
export async function getBookBlob(id: string): Promise<Blob | undefined> {
  return (await get<{ blob: Blob }>('files', id))?.blob;
}
export async function getCoverBlob(id: string): Promise<Blob | undefined> {
  return (await get<{ blob: Blob }>('covers', id))?.blob;
}
export const getProgress = (id: string) => get<Progress>('progress', id);
export const getAudioProgress = (id: string) => get<AudioProgress>('audioProgress', id);
export const listProgress = () => getAll<Progress>('progress');

export async function removeBook(id: string) {
  await deleteBookData(id);
  notifyChange();
}

export function statusFor(percent: number, opened: boolean, completedAt: number | null): BookStatus {
  if (completedAt || percent >= 99.5) return 'completed';
  return opened || percent > 0 ? 'reading' : 'not-started';
}

export async function markOpened(id: string) {
  const db = await openDB();
  const tx = db.transaction('books', 'readwrite');
  const r = tx.objectStore('books').get(id);
  r.onsuccess = () => {
    const b = r.result as Book | undefined;
    if (!b) return;
    b.lastOpenedAt = Date.now();
    tx.objectStore('books').put(b);
  };
  await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  notifyChange();
}

// ---------------------------------------------------------------- progress (normal reading marker)
export async function saveProgress(bookId: string, locator: Locator, percent: number) {
  const db = await openDB();
  const tx = db.transaction(['books', 'progress'], 'readwrite');
  const r = tx.objectStore('books').get(bookId);
  r.onsuccess = () => {
    const b = r.result as Book | undefined;
    if (!b) return; // book was deleted meanwhile: do not create orphan progress
    const pct = Math.max(0, Math.min(100, percent));
    b.percent = pct;
    if (pct >= 99.5 && !b.completedAt) b.completedAt = Date.now();
    b.status = statusFor(pct, true, b.completedAt);
    tx.objectStore('books').put(b);
    tx.objectStore('progress').put({ bookId, locator, percent: pct, updatedAt: Date.now() } satisfies Progress);
  };
  await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  notifyChange();
}

// ---------------------------------------------------------------- audio progress (independent)
export async function saveAudioProgress(bookId: string, unit: number, passage: number) {
  const db = await openDB();
  const tx = db.transaction(['books', 'audioProgress'], 'readwrite');
  const r = tx.objectStore('books').count(IDBKeyRange.only(bookId));
  r.onsuccess = () => {
    if (!r.result) return;
    tx.objectStore('audioProgress').put({ bookId, unit, passage, updatedAt: Date.now() } satisfies AudioProgress);
  };
  await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}

/**
 * Debounced writer. Each pending write carries its own bookId, so a pending save for Book A
 * can never be applied to Book B. flush() writes immediately.
 */
export class DebouncedSaver<T extends { bookId: string }> {
  private pending: T | null = null;
  private timer: number | undefined;
  constructor(private write: (v: T) => Promise<void>, private delay = 700) {}
  schedule(v: T) {
    this.pending = v;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), this.delay);
  }
  async flush() {
    window.clearTimeout(this.timer);
    const v = this.pending;
    this.pending = null;
    if (v) { try { await this.write(v); } catch (e) { console.warn('save failed', e); } }
  }
}

// ---------------------------------------------------------------- annotations
export const listAnnotations = (bookId: string) => getAllByIndex<Annotation>('annotations', 'bookId', bookId);

export async function addAnnotation(a: Omit<Annotation, 'id' | 'createdAt' | 'updatedAt'>): Promise<Annotation> {
  const full: Annotation = { ...a, id: uid(), createdAt: Date.now(), updatedAt: Date.now() };
  await put('annotations', full);
  notifyChange();
  return full;
}
export async function updateAnnotation(id: string, patch: Partial<Annotation>) {
  const cur = await get<Annotation>('annotations', id);
  if (!cur) return;
  await put('annotations', { ...cur, ...patch, id: cur.id, bookId: cur.bookId, updatedAt: Date.now() });
  notifyChange();
}
export async function deleteAnnotation(id: string) {
  const db = await openDB();
  const tx = db.transaction('annotations', 'readwrite');
  tx.objectStore('annotations').delete(id);
  await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  notifyChange();
}
export type { AnnotationKind };

// ---------------------------------------------------------------- reading sessions
const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Counts time only while the page is visible and the reader is open. */
export class SessionTracker {
  private session: Session;
  private timer: number | undefined;
  private lastTick = Date.now();
  private dirty = false;
  constructor(bookId: string) {
    const now = Date.now();
    this.session = { bookId, date: dayKey(now), startedAt: now, seconds: 0, units: [] };
  }
  start() {
    this.lastTick = Date.now();
    this.timer = window.setInterval(() => void this.tick(), 5000);
    document.addEventListener('visibilitychange', this.onVis);
  }
  private onVis = () => {
    if (document.visibilityState === 'hidden') void this.tick(); else this.lastTick = Date.now();
  };
  visit(unit: number) {
    if (!this.session.units.includes(unit)) { this.session.units.push(unit); this.dirty = true; }
  }
  async tick() {
    const now = Date.now();
    if (document.visibilityState === 'visible') {
      const delta = Math.min(10, Math.round((now - this.lastTick) / 1000)); // cap: avoids counting sleep time
      this.session.seconds += delta;
      this.dirty = this.dirty || delta > 0;
    }
    this.lastTick = now;
    if (this.dirty && this.session.seconds + this.session.units.length > 0) {
      this.dirty = false;
      try {
        const db = await openDB();
        const tx = db.transaction('sessions', 'readwrite');
        const r = tx.objectStore('sessions').put(this.session);
        r.onsuccess = () => { this.session.id = r.result as number; };
        await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
      } catch { /* ignore */ }
    }
  }
  async stop() {
    window.clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVis);
    await this.tick();
    notifyChange();
  }
}

export const listSessions = () => getAll<Session>('sessions');

// ---------------------------------------------------------------- settings
export async function loadSettings(): Promise<Settings> {
  const row = await get<{ key: string; value: Partial<Settings> }>('settings', 'prefs');
  return { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
}
export async function saveSettings(s: Settings) {
  await put('settings', { key: 'prefs', value: s });
  try { localStorage.setItem('nhess-theme', s.theme); } catch { /* ignore */ }
}
