/**
 * Translation for the reader. Free, no API key, no backend of our own.
 *
 * Engine: MyMemory (with Google's free web endpoint as a fallback) (https://mymemory.translated.net). Online only: the text being translated is sent to
 * that service, and nothing else is. The UI asks for consent before the first request.
 * Limits (as published by MyMemory): 500 bytes per request, ~5,000 characters/day per IP when anonymous,
 * ~50,000/day when the optional `de` e-mail parameter is supplied.
 *
 * Chrome's built-in on-device Translator API is NOT used: it does not support Tagalog.
 */
import { FEMALE, splitPassages } from './speech';

export interface Lang {
  code: string; // MyMemory language code
  name: string;
  /** BCP-47 prefixes used to find a matching text-to-speech voice on the device */
  speech: string[];
}

export const LANGS: Lang[] = [
  { code: 'tl', name: 'Tagalog', speech: ['fil', 'tl'] },
  { code: 'ceb', name: 'Cebuano', speech: ['ceb'] },
  { code: 'ilo', name: 'Ilocano', speech: ['ilo'] },
  { code: 'en', name: 'English', speech: ['en'] },
  { code: 'es', name: 'Spanish', speech: ['es'] },
  { code: 'ja', name: 'Japanese', speech: ['ja'] },
  { code: 'ko', name: 'Korean', speech: ['ko'] },
  { code: 'zh-CN', name: 'Chinese (Simpl.)', speech: ['zh'] },
  { code: 'fr', name: 'French', speech: ['fr'] },
  { code: 'de', name: 'German', speech: ['de'] },
  { code: 'nl', name: 'Dutch', speech: ['nl'] },
  { code: 'pt', name: 'Portuguese', speech: ['pt'] },
  { code: 'id', name: 'Indonesian', speech: ['id'] },
  { code: 'ar', name: 'Arabic', speech: ['ar'] },
  { code: 'hi', name: 'Hindi', speech: ['hi'] },
];

export const langByCode = (code: string): Lang => LANGS.find((l) => l.code === code) ?? LANGS[0];

export type TranslateErrorKind = 'offline' | 'blocked' | 'quota' | 'failed';
export class TranslateError extends Error {
  constructor(public kind: TranslateErrorKind, message: string) { super(message); }
}

export const FREE_DAILY_LIMIT = 5000;
export const EMAIL_DAILY_LIMIT = 50000;
const MAX_BYTES = 450; // MyMemory allows 500 bytes per request; keep a safety margin

const enc = new TextEncoder();
const bytes = (s: string) => enc.encode(s).length;

/** Split text into pieces that each fit one request, preferring sentence boundaries. */
export function chunkText(text: string, maxBytes = MAX_BYTES): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out: string[] = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const piece of splitPassages(clean, 300)) {
    if (bytes(piece) > maxBytes) {
      // a single over-long sentence: break it on spaces, then by characters as the last resort
      push();
      let part = '';
      for (const w of piece.split(' ')) {
        if (bytes(part + ' ' + w) > maxBytes && part) { out.push(part.trim()); part = ''; }
        if (bytes(w) > maxBytes) { for (const ch of Array.from(w)) { if (bytes(part + ch) > maxBytes) { out.push(part); part = ''; } part += ch; } }
        else part += (part ? ' ' : '') + w;
      }
      if (part.trim()) out.push(part.trim());
      continue;
    }
    if (cur && bytes(cur + ' ' + piece) > maxBytes) push();
    cur += (cur ? ' ' : '') + piece;
  }
  push();
  return out;
}

// ---- how much has been sent today (approximate; the real counter is MyMemory's, per IP / e-mail)
const USED_KEY = 'nhess.translate.used';
export function usedToday(): number {
  try {
    const v = JSON.parse(localStorage.getItem(USED_KEY) ?? 'null') as { day: string; n: number } | null;
    return v && v.day === new Date().toDateString() ? v.n : 0;
  } catch { return 0; }
}
function addUsed(n: number) {
  try { localStorage.setItem(USED_KEY, JSON.stringify({ day: new Date().toDateString(), n: usedToday() + n })); } catch { /* storage may be blocked */ }
}

const cache = new Map<string, string>();

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
}

// Identical requests that are already on their way share one network call, so a double click, a re-render
// or React's dev-mode double effects can never spend the small daily quota twice.
const inflight = new Map<string, Promise<string>>();

export async function translateChunk(text: string, from: string, to: string, email: string | undefined, signal?: AbortSignal): Promise<string> {
  const key = `${from}|${to}|${text}`;
  const hit = cache.get(key);
  if (hit != null) return hit;
  if (from === to) return text;
  let p = inflight.get(key);
  if (!p) {
    p = fetchOne(text, from, to, email).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  const out = await p;
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return out;
}

/** Try MyMemory first; if it is blocked, over its limit or fails, fall back to Google's free web endpoint. */
async function fetchOne(text: string, from: string, to: string, email: string | undefined): Promise<string> {
  try {
    return await fetchMyMemory(text, from, to, email);
  } catch (e) {
    if (!(e instanceof TranslateError) || e.kind === 'offline') throw e;
    try { return await fetchGoogle(text, from, to); } catch { throw e; }
  }
}

/** Google's keyless web translate endpoint (unofficial, CORS-enabled). Used only as a fallback. */
async function fetchGoogle(text: string, from: string, to: string): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new TranslateError('failed', 'Fallback translation failed.');
  const data = (await res.json()) as unknown;
  const parts = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : [];
  const out = parts.map((p) => (Array.isArray(p) && typeof p[0] === 'string' ? p[0] : '')).join('').trim();
  if (!out) throw new TranslateError('failed', 'Fallback translation was empty.');
  addUsed(text.length);
  cache.set(`${from}|${to}|${text}`, out);
  return out;
}

async function fetchMyMemory(text: string, from: string, to: string, email: string | undefined): Promise<string> {
  const key = `${from}|${to}|${text}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${from}|${to}`)}${email ? `&de=${encodeURIComponent(email)}` : ''}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new TranslateError('offline', 'You are offline. Translation needs an internet connection.');
    throw new TranslateError('blocked', 'Could not reach the translation service. Check your connection, or this page may be blocking outside requests.');
  }
  let data: { responseStatus?: number | string; responseDetails?: string; responseData?: { translatedText?: string } } | null = null;
  try { data = await res.json(); } catch { /* handled below */ }
  const status = Number(data?.responseStatus ?? res.status);
  const out = data?.responseData?.translatedText ?? '';
  const details = data?.responseDetails ?? '';
  if (status === 429 || /MYMEMORY WARNING|ALL AVAILABLE FREE TRANSLATIONS/i.test(out + ' ' + details)) {
    throw new TranslateError('quota', 'The free daily translation limit has been reached.');
  }
  if (status !== 200 || !out) throw new TranslateError('failed', details || 'The translation service could not translate this text.');
  const clean = decodeEntities(out);
  addUsed(text.length);
  cache.set(key, clean);
  if (cache.size > 400) cache.delete(cache.keys().next().value as string);
  return clean;
}

export interface Pair { src: string; out: string }

/** Translate text chunk by chunk, reporting partial results so long pages show up progressively. */
export async function translateText(
  text: string, from: string, to: string, email: string | undefined,
  onProgress: (pairs: Pair[], total: number) => void, signal?: AbortSignal,
): Promise<Pair[]> {
  const chunks = chunkText(text);
  const pairs: Pair[] = [];
  onProgress(pairs, chunks.length);
  for (const c of chunks) {
    const out = await translateChunk(c, from, to, email, signal);
    pairs.push({ src: c, out });
    onProgress([...pairs], chunks.length);
  }
  return pairs;
}

export function googleTranslateUrl(text: string, from: string, to: string): string {
  return `https://translate.google.com/?sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&text=${encodeURIComponent(text.slice(0, 1800))}&op=translate`;
}

/** Installed text-to-speech voices that can speak the given language, best sounding first. */
export function voicesFor(lang: Lang): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const match = (v: SpeechSynthesisVoice) => { const l = v.lang.toLowerCase().replace('_', '-'); return lang.speech.some((p) => l === p || l.startsWith(p + '-')); };
  const score = (v: SpeechSynthesisVoice) => (/natural|neural|online|premium|enhanced/i.test(v.name) ? 20 : 0) + (FEMALE.test(v.name) ? 10 : 0) + (v.localService ? 1 : 0);
  return window.speechSynthesis.getVoices().filter(match).sort((a, b) => score(b) - score(a));
}
