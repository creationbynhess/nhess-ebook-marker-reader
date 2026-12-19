export type BookFormat = 'pdf' | 'epub';
export type BookStatus = 'not-started' | 'reading' | 'completed';

export interface Book {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  fileName: string;
  size: number;
  hash: string; // SHA-256 of the file, used for duplicate detection
  addedAt: number;
  lastOpenedAt: number | null;
  /** pages (pdf) or chapters (epub) */
  units: number;
  percent: number; // 0..100, normal reading progress
  status: BookStatus;
  completedAt: number | null;
  /** false = scanned PDF without selectable text */
  hasText: boolean | null;
  hasCover: boolean;
  /** Set when the stored file is NOT an EPUB/PDF: it is converted to the reflowable reader when opened. */
  source?: 'txt' | 'md' | 'html' | 'rtf' | 'docx' | 'image';
}

/** Stable location inside a book. Never screen coordinates. */
export type Locator =
  | { kind: 'pdf'; page: number; scroll: number } // page is 1-based, scroll 0..1 within page
  | { kind: 'epub'; spine: number; scroll: number; href?: string; title?: string }; // spine is 0-based

export interface Progress {
  bookId: string;
  locator: Locator;
  percent: number;
  updatedAt: number;
}

/** Read-aloud position, kept completely separate from Progress. */
export interface AudioProgress {
  bookId: string;
  unit: number; // pdf: page (1-based), epub: spine index (0-based)
  passage: number; // index of passage inside that unit
  updatedAt: number;
}

export type AnnotationKind = 'highlight' | 'underline' | 'note' | 'bookmark';

export interface Annotation {
  id: string;
  bookId: string;
  kind: AnnotationKind;
  color: string; // key from HIGHLIGHT_COLORS
  /** Text typed by the user (note body or bookmark title) */
  text: string;
  /** The selected passage */
  quote: string;
  /** unit: pdf page (1-based) / epub spine index (0-based) */
  unit: number;
  /** character offsets inside the unit's text (null for bookmarks) */
  start: number | null;
  end: number | null;
  /** surrounding text, used to re-anchor if offsets drift */
  prefix: string;
  suffix: string;
  /** For bookmarks inside epub: scroll ratio */
  scroll?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Session {
  id?: number;
  bookId: string;
  date: string; // YYYY-MM-DD (local)
  startedAt: number;
  seconds: number;
  units: number[]; // distinct pages/chapters visited
}

export type ThemeMode = 'dark' | 'light';
export type ReaderTheme = 'night' | 'paper' | 'sepia' | 'slate';

export interface Settings {
  theme: ThemeMode;
  fontSize: number; // percent, 100 = default
  lineHeight: number; // 1.2 - 2.2
  readerTheme: ReaderTheme;
  readingMode: 'standard' | 'focus';
  contentWidth: number; // px for epub text column
  voiceURI: string | null;
  speechRate: number;
  volume: number;
  /** translation: language the book is in / language to translate into (MyMemory codes) */
  translateFrom: string;
  translateTo: string;
  /** user agreed that translated text is sent to the online translation service */
  translateConsent: boolean;
  /** optional e-mail that raises the free daily limit (sent only to the translation service) */
  translateEmail: string;
  /** OCR (text recognition) language code(s) and whether scanned pages are recognized automatically */
  /** welcome music (generated in the browser) and its loudness, 0 to 1 */
  music: boolean;
  musicVolume: number;
  ocrLang: string;
  ocrAuto: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  fontSize: 100,
  lineHeight: 1.6,
  readerTheme: 'night',
  readingMode: 'standard',
  contentWidth: 720,
  voiceURI: null,
  speechRate: 1,
  volume: 1,
  translateFrom: 'en',
  translateTo: 'tl',
  translateConsent: false,
  translateEmail: '',
  music: true,
  musicVolume: 0.5,
  ocrLang: 'eng',
  ocrAuto: true,
};

export const HIGHLIGHT_COLORS: Record<string, { label: string; css: string }> = {
  blue: { label: 'Sky', css: '96,165,250' },
  teal: { label: 'Teal', css: '45,212,191' },
  violet: { label: 'Violet', css: '167,139,250' },
  rose: { label: 'Rose', css: '251,113,133' },
  green: { label: 'Green', css: '74,222,128' },
};
