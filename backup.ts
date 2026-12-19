/**
 * Backup = one ZIP file:
 *   nhess-backup.json          all metadata, progress, audio progress, annotations, sessions, settings
 *   books/<bookId>.<pdf|epub|txt|docx|...>  the original eBook files
 *   covers/<bookId>.jpg        cover images
 *
 * Restore never overwrites an existing book. See importBackup() for the merge rules.
 */
import JSZip from 'jszip';
import type { Annotation, AudioProgress, Book, Progress, Session } from './types';
import { get, getAll, notifyChange, openDB, transact } from './db';
import { statusFor, uid } from './library';
import { extOf } from './convert';
import type { OcrPage } from './ocr/types';

const APP = 'nhess-ebook-reader';
const FORMAT = 1;

interface BackupFile {
  app: string; formatVersion: number; createdAt: number;
  books: Book[]; progress: Progress[]; audioProgress: AudioProgress[];
  annotations: Annotation[]; sessions: Session[]; settings: unknown;
  /** recognized text (OCR) per page; optional so older backups still load */
  ocr?: OcrPage[];
}

export async function exportBackup(onProgress?: (pct: number, label: string) => void): Promise<Blob> {
  const [books, progress, audioProgress, annotations, sessions, settings, ocr] = await Promise.all([
    getAll<Book>('books'), getAll<Progress>('progress'), getAll<AudioProgress>('audioProgress'),
    getAll<Annotation>('annotations'), getAll<Session>('sessions'), get<{ value: unknown }>('settings', 'prefs'), getAll<OcrPage>('ocr'),
  ]);
  const zip = new JSZip();
  const meta: BackupFile = {
    app: APP, formatVersion: FORMAT, createdAt: Date.now(),
    books, progress, audioProgress, annotations, sessions, settings: settings?.value ?? null, ocr,
  };
  zip.file('nhess-backup.json', JSON.stringify(meta));
  let i = 0;
  for (const b of books) {
    onProgress?.(Math.round((i / Math.max(1, books.length)) * 60), `Collecting ${b.title}`);
    const f = await get<{ blob: Blob }>('files', b.id);
    if (f) zip.file(`books/${b.id}.${backupExt(b)}`, f.blob, { binary: true, compression: 'STORE' });
    const c = await get<{ blob: Blob }>('covers', b.id);
    if (c) zip.file(`covers/${b.id}.jpg`, c.blob, { binary: true, compression: 'STORE' });
    i++;
  }
  return zip.generateAsync({ type: 'blob', streamFiles: true, compression: 'STORE' }, (m) => onProgress?.(60 + Math.round(m.percent * 0.4), 'Creating ZIP'));
}

export interface RestoreReport {
  addedBooks: string[];
  duplicateBooks: string[];
  renamedIds: number;
  annotationsAdded: number;
  progressRestored: number;
  sessionsAdded: number;
  settingsRestored: boolean;
  errors: string[];
}

/** File extension used inside the backup zip: the original extension for converted formats. */
const backupExt = (b: { format: string; source?: string; fileName: string }) => (b.source ? (extOf(b.fileName) || b.source) : b.format);

function validate(x: unknown): asserts x is BackupFile {
  const b = x as Partial<BackupFile>;
  if (!b || b.app !== APP) throw new Error('This is not a NHESS Reader backup file.');
  if (typeof b.formatVersion !== 'number' || b.formatVersion > FORMAT) throw new Error('This backup was made by a newer version of the app. Please update the app first.');
  for (const k of ['books', 'progress', 'audioProgress', 'annotations', 'sessions'] as const) {
    if (!Array.isArray(b[k])) throw new Error(`Backup is damaged (missing "${k}").`);
  }
  for (const bk of b.books!) {
    if (!bk || typeof bk.id !== 'string' || typeof bk.title !== 'string' || (bk.format !== 'pdf' && bk.format !== 'epub') || typeof bk.hash !== 'string') {
      throw new Error('Backup is damaged (a book entry is invalid).');
    }
  }
}

export async function importBackup(file: File, onProgress?: (pct: number, label: string) => void): Promise<RestoreReport> {
  const report: RestoreReport = { addedBooks: [], duplicateBooks: [], renamedIds: 0, annotationsAdded: 0, progressRestored: 0, sessionsAdded: 0, settingsRestored: false, errors: [] };
  onProgress?.(2, 'Opening backup');
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new Error('This file is not a valid backup ZIP.'); }
  const jf = zip.file('nhess-backup.json');
  if (!jf) throw new Error('This ZIP has no nhess-backup.json, so it is not a NHESS Reader backup.');
  let data: unknown;
  try { data = JSON.parse(await jf.async('string')); } catch { throw new Error('Backup data is damaged and cannot be read.'); }
  validate(data);

  const local = await getAll<Book>('books');
  const byHash = new Map(local.map((b) => [b.hash, b]));
  const localIds = new Set(local.map((b) => b.id));
  const idMap = new Map<string, string>(); // backup id -> local id
  const newlyAdded = new Set<string>();

  // 1) books
  let n = 0;
  for (const b of data.books) {
    n++;
    onProgress?.(5 + Math.round((n / Math.max(1, data.books.length)) * 70), `Restoring ${b.title}`);
    const dup = byHash.get(b.hash);
    if (dup) { idMap.set(b.id, dup.id); report.duplicateBooks.push(b.title); continue; }
    const fEntry = zip.file(`books/${b.id}.${backupExt(b)}`);
    if (!fEntry) { report.errors.push(`"${b.title}": the book file is missing from the backup.`); continue; }
    try {
      let newId = b.id;
      if (localIds.has(newId)) { newId = uid(); report.renamedIds++; }
      const fileBlob = new Blob([await fEntry.async('arraybuffer')], { type: b.format === 'pdf' ? 'application/pdf' : b.source ? 'application/octet-stream' : 'application/epub+zip' });
      const cEntry = zip.file(`covers/${b.id}.jpg`);
      const coverBlob = cEntry ? new Blob([await cEntry.async('arraybuffer')], { type: 'image/jpeg' }) : null;
      const rec: Book = { ...b, id: newId, hasCover: !!coverBlob };
      await transact(['books', 'files', 'covers'], (s) => {
        s('books').add(rec);
        s('files').add({ bookId: newId, blob: fileBlob });
        if (coverBlob) s('covers').add({ bookId: newId, blob: coverBlob });
      });
      idMap.set(b.id, newId);
      localIds.add(newId);
      byHash.set(rec.hash, rec);
      newlyAdded.add(newId);
      report.addedBooks.push(b.title);
    } catch (e) {
      report.errors.push(`"${b.title}": ${(e as Error).message}`);
    }
  }

  // 2) annotations (never overwrite: existing ids are kept untouched)
  onProgress?.(80, 'Restoring highlights and notes');
  const existingAnn = new Map((await getAll<Annotation>('annotations')).map((a) => [a.id, a]));
  const annToAdd: Annotation[] = [];
  for (const a of data.annotations) {
    const target = idMap.get(a.bookId);
    if (!target) continue;
    const ex = existingAnn.get(a.id);
    if (ex && ex.bookId === target) continue; // already there
    annToAdd.push({ ...a, bookId: target, id: ex ? uid() : a.id });
  }
  if (annToAdd.length) await transact(['annotations'], (s) => annToAdd.forEach((a) => s('annotations').put(a)));
  report.annotationsAdded = annToAdd.length;

  // 3) progress: newer position wins, never blindly overwritten
  onProgress?.(88, 'Restoring reading positions');
  const db = await openDB();
  for (const p of data.progress) {
    const target = idMap.get(p.bookId);
    if (!target) continue;
    const cur = await get<Progress>('progress', target);
    if (cur && cur.updatedAt >= p.updatedAt) continue;
    const bk = await get<Book>('books', target);
    if (!bk) continue;
    const completedAt = bk.completedAt ?? (p.percent >= 99.5 ? Date.now() : null);
    await transact(['progress', 'books'], (s) => {
      s('progress').put({ ...p, bookId: target });
      s('books').put({ ...bk, percent: p.percent, completedAt, status: statusFor(p.percent, true, completedAt) });
    });
    report.progressRestored++;
  }
  for (const p of data.audioProgress) {
    const target = idMap.get(p.bookId);
    if (!target) continue;
    const cur = await get<AudioProgress>('audioProgress', target);
    if (cur && cur.updatedAt >= p.updatedAt) continue;
    await transact(['audioProgress'], (s) => s('audioProgress').put({ ...p, bookId: target }));
  }
  // last opened date: keep the newest
  for (const b of data.books) {
    const target = idMap.get(b.id);
    if (!target || !b.lastOpenedAt) continue;
    const bk = await get<Book>('books', target);
    if (bk && (bk.lastOpenedAt ?? 0) < b.lastOpenedAt) await transact(['books'], (s) => s('books').put({ ...bk, lastOpenedAt: b.lastOpenedAt }));
  }

  // 4) sessions (de-duplicated by book + start time)
  onProgress?.(94, 'Restoring statistics');
  const have = new Set((await getAll<Session>('sessions')).map((s) => `${s.bookId}|${s.startedAt}`));
  const sess: Session[] = [];
  for (const s of data.sessions) {
    const target = idMap.get(s.bookId);
    if (!target || have.has(`${target}|${s.startedAt}`)) continue;
    const { id: _drop, ...rest } = s; void _drop;
    sess.push({ ...rest, bookId: target });
  }
  if (sess.length) await transact(['sessions'], (st) => sess.forEach((x) => st('sessions').add(x)));
  report.sessionsAdded = sess.length;

  // 4b) recognized text (OCR) for the books that were just added, so scanned books keep their text
  const ocrRows: OcrPage[] = [];
  for (const o of data.ocr ?? []) {
    const target = idMap.get(o.bookId);
    if (!target || !newlyAdded.has(target) || !Array.isArray(o.words)) continue;
    ocrRows.push({ ...o, bookId: target, key: `${target}:${o.unit}` });
  }
  if (ocrRows.length) await transact(['ocr'], (st) => ocrRows.forEach((x) => st('ocr').put(x)));

  // 5) settings: only when this device has none yet
  if (data.settings && !(await get('settings', 'prefs'))) {
    await transact(['settings'], (s) => s('settings').put({ key: 'prefs', value: data.settings }));
    report.settingsRestored = true;
  }
  void db;
  onProgress?.(100, 'Done');
  notifyChange();
  return report;
}
