/**
 * IndexedDB layer. Everything the user owns lives here, in their own browser.
 *
 * Stores
 *  books         metadata only (small)            key: id
 *  files         the original PDF/EPUB Blob       key: bookId
 *  covers        cover image Blob                 key: bookId
 *  progress      normal reading marker            key: bookId
 *  audioProgress read-aloud marker (separate!)    key: bookId
 *  annotations   highlight/underline/note/bookmark  key: id, index: bookId
 *  sessions      reading sessions for statistics  key: auto, index: bookId
 *  settings      user preferences                 key: key
 *  ocr           recognized text per page (v2)    key: bookId:unit, index: bookId
 *
 * Adding a new version: bump DB_VERSION and add a step in `upgrade()`.
 * Existing data is never dropped by an upgrade.
 */
export const DB_NAME = 'nhess-reader';
export const DB_VERSION = 2;

export type StoreName =
  | 'books' | 'files' | 'covers' | 'progress' | 'audioProgress' | 'annotations' | 'sessions' | 'settings' | 'ocr';

let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase, oldVersion: number, tx: IDBTransaction) {
  if (oldVersion < 1) {
    db.createObjectStore('books', { keyPath: 'id' }).createIndex('hash', 'hash', { unique: false });
    db.createObjectStore('files', { keyPath: 'bookId' });
    db.createObjectStore('covers', { keyPath: 'bookId' });
    db.createObjectStore('progress', { keyPath: 'bookId' });
    db.createObjectStore('audioProgress', { keyPath: 'bookId' });
    db.createObjectStore('annotations', { keyPath: 'id' }).createIndex('bookId', 'bookId', { unique: false });
    db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true }).createIndex('bookId', 'bookId', { unique: false });
    db.createObjectStore('settings', { keyPath: 'key' });
  }
  if (oldVersion < 2) {
    // recognized text for scanned pages / images (a cache that can be rebuilt; the original files are never changed)
    db.createObjectStore('ocr', { keyPath: 'key' }).createIndex('bookId', 'bookId', { unique: false });
  }
  // if (oldVersion < 3) { ...future migrations go here, never delete stores with user data... }
  void tx;
}

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('This browser does not support IndexedDB, so books cannot be stored.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion, req.transaction!);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error ?? new Error('Could not open the database')); };
    req.onblocked = () => reject(new Error('Database is blocked by another open tab. Close other tabs of this app and retry.'));
  });
  return dbPromise;
}

export function friendlyError(e: unknown): Error {
  const err = e as DOMException;
  if (err?.name === 'QuotaExceededError') {
    return new Error('Your device storage is full. Free up space or remove some books, then try again.');
  }
  return e instanceof Error ? e : new Error(String(e));
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(friendlyError(req.error));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(friendlyError(tx.error));
    tx.onabort = () => rej(friendlyError(tx.error));
  });
}

export async function get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDB();
  return wrap(db.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>;
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDB();
  return wrap(db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
}

export async function getAllByIndex<T>(store: StoreName, index: string, key: IDBValidKey): Promise<T[]> {
  const db = await openDB();
  return wrap(db.transaction(store).objectStore(store).index(index).getAll(key)) as Promise<T[]>;
}

export async function put(store: StoreName, value: unknown): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await done(tx);
}

export async function putMany(store: StoreName, values: unknown[]): Promise<void> {
  if (!values.length) return;
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const v of values) os.put(v);
  await done(tx);
}

export async function del(store: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await done(tx);
}

/** Run several writes in ONE transaction: all succeed or none do. */
export async function transact(
  stores: StoreName[],
  fn: (s: (name: StoreName) => IDBObjectStore) => void,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(stores, 'readwrite');
  fn((n) => tx.objectStore(n));
  await done(tx);
}

/** Delete every row (by bookId) from the per-book stores, plus the book itself, atomically. */
export async function deleteBookData(bookId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['books', 'files', 'covers', 'progress', 'audioProgress', 'annotations', 'sessions', 'ocr'], 'readwrite');
  for (const s of ['books', 'files', 'covers', 'progress', 'audioProgress'] as const) tx.objectStore(s).delete(bookId);
  for (const s of ['annotations', 'sessions', 'ocr'] as const) {
    const idx = tx.objectStore(s).index('bookId');
    const cur = idx.openKeyCursor(IDBKeyRange.only(bookId));
    cur.onsuccess = () => {
      const c = cur.result;
      if (c) { tx.objectStore(s).delete(c.primaryKey); c.continue(); }
    };
  }
  await done(tx);
}

export async function clearEverything(): Promise<void> {
  const db = await openDB();
  const names = Array.from(db.objectStoreNames) as StoreName[];
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  await done(tx);
}

/** Remove rows that point to a book that no longer exists. Returns how many rows were removed. */
export async function repairIntegrity(): Promise<number> {
  const db = await openDB();
  const ids = new Set((await getAll<{ id: string }>('books')).map((b) => b.id));
  let removed = 0;
  const tx = db.transaction(['files', 'covers', 'progress', 'audioProgress', 'annotations', 'sessions', 'ocr'], 'readwrite');
  for (const s of ['files', 'covers', 'progress', 'audioProgress', 'annotations', 'sessions', 'ocr'] as const) {
    const cur = tx.objectStore(s).openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      if (!ids.has((c.value as { bookId: string }).bookId)) { c.delete(); removed++; }
      c.continue();
    };
  }
  await done(tx);
  return removed;
}

// ---------- tiny change notifier so the UI can refresh ----------
type Listener = () => void;
const listeners = new Set<Listener>();
export function onDataChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function notifyChange() { listeners.forEach((l) => l()); }

// ---------- storage estimate ----------
export interface StorageInfo { usage: number | null; quota: number | null; persisted: boolean | null; }
export async function storageInfo(): Promise<StorageInfo> {
  const nav = navigator as Navigator;
  let usage: number | null = null, quota: number | null = null, persisted: boolean | null = null;
  try {
    if (nav.storage?.estimate) { const e = await nav.storage.estimate(); usage = e.usage ?? null; quota = e.quota ?? null; }
    if (nav.storage?.persisted) persisted = await nav.storage.persisted();
  } catch { /* ignore */ }
  return { usage, quota, persisted };
}
export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
