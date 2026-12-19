/**
 * Read Aloud on top of the browser's SpeechSynthesis API (free, no keys, no servers).
 * Voices come from the user's operating system / browser, so they differ per device.
 */

export interface VoiceInfo { voice: SpeechSynthesisVoice; score: number; suggested: boolean; local: boolean }

export const FEMALE = /\b(samantha|karen|moira|tessa|serena|victoria|allison|ava|susan|zira|hazel|aria|jenny|libby|sonia|michelle|emma|olivia|amy|joanna|salli|kendra|kimberly|ivy|nicole|catherine|fiona|veena|natasha|clara|nova|female|woman|girl|heera|linda|eva|sara|jessa|ana|ruby|mia|maisie)\b/i;
const MALE = /\b(david|mark|daniel|alex|fred|george|guy|ryan|james|thomas|oliver|arthur|rishi|brian|eric|male|man|christopher|roger|steffan|liam|richard|ravi)\b/i;

export function scoreVoice(v: SpeechSynthesisVoice): number {
  const name = v.name;
  let s = 0;
  if (/^en[-_]/i.test(v.lang) || v.lang.toLowerCase() === 'en') s += 40; else return -100 + (FEMALE.test(name) ? 5 : 0);
  if (/en[-_](us|gb|au|ie|za|in|ca)/i.test(v.lang)) s += 4;
  if (FEMALE.test(name) || /google (uk|us) english female/i.test(name)) s += 30;
  if (MALE.test(name) && !FEMALE.test(name)) s -= 40;
  if (/natural|neural|online|premium|enhanced|wavenet|siri/i.test(name)) s += 25; // more human-sounding engines
  if (/compact|espeak|robot/i.test(name)) s -= 25;
  if (/google/i.test(name) && !/female/i.test(name)) s -= 6;
  return s;
}

export function getRankedVoices(): VoiceInfo[] {
  if (!('speechSynthesis' in window)) return [];
  const voices = window.speechSynthesis.getVoices();
  const ranked = voices
    .map((voice) => ({ voice, score: scoreVoice(voice), local: voice.localService, suggested: false }))
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));
  let n = 0;
  for (const r of ranked) if (r.score >= 70 && n < 4) { r.suggested = true; n++; }
  if (!n && ranked[0]?.score >= 40) ranked[0].suggested = true;
  return ranked;
}

/** Voices load asynchronously in most browsers. */
export function whenVoicesReady(cb: () => void): () => void {
  if (!('speechSynthesis' in window)) return () => {};
  const ss = window.speechSynthesis;
  cb();
  ss.addEventListener('voiceschanged', cb);
  const t = window.setTimeout(cb, 600);
  return () => { ss.removeEventListener('voiceschanged', cb); window.clearTimeout(t); };
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

/** Split text into short, speakable passages (sentences grouped up to ~max characters). */
export function splitPassages(text: string, max = 240): string[] {
  const clean = text.replace(/\r/g, '').trim();
  if (!clean) return [];
  const sentences: string[] = [];
  for (const para of clean.split(/\n+/)) {
    const p = para.trim();
    if (!p) continue;
    const parts = p.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g) ?? [p];
    for (const s of parts) if (s.trim()) sentences.push(s.trim());
    sentences.push('\u0000'); // paragraph break marker: never merge across paragraphs
  }
  const out: string[] = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const s of sentences) {
    if (s === '\u0000') { push(); continue; }
    if (s.length > max) {
      push();
      let rest = s;
      while (rest.length > max) {
        let cut = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf('; ', max), rest.lastIndexOf(' ', max));
        if (cut < max * 0.4) cut = max;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1);
      }
      cur = rest;
      continue;
    }
    if ((cur + ' ' + s).length > max) push();
    cur = cur ? cur + ' ' + s : s;
  }
  push();
  return out;
}

export type EngineState = 'idle' | 'playing' | 'paused';

export interface EngineOptions {
  getVoice: () => SpeechSynthesisVoice | null;
  getRate: () => number;
  getVolume: () => number;
  onPassage: (index: number, text: string) => void;
  onFinished: () => void; // all passages of this unit finished naturally
  onState: (s: EngineState) => void;
  onError: (msg: string) => void;
}

export class SpeechEngine {
  private passages: string[] = [];
  private index = 0;
  private gen = 0; // generation counter: ignores events from cancelled utterances
  state: EngineState = 'idle';
  private retries = 0;
  constructor(private o: EngineOptions) {}

  private setState(s: EngineState) { this.state = s; this.o.onState(s); }

  load(passages: string[], start = 0) {
    this.cancelSpeech();
    this.passages = passages;
    this.index = Math.max(0, Math.min(start, Math.max(0, passages.length - 1)));
  }

  get count() { return this.passages.length; }
  get position() { return this.index; }

  private cancelSpeech() {
    this.gen++;
    if (speechSupported()) window.speechSynthesis.cancel();
  }

  play(from?: number) {
    if (!speechSupported()) { this.o.onError('Read Aloud is not supported by this browser.'); return; }
    if (!this.passages.length) { this.o.onError('There is no readable text here.'); return; }
    if (from != null) this.index = Math.max(0, Math.min(from, this.passages.length - 1));
    this.speakCurrent();
  }

  private speakCurrent() {
    this.cancelSpeech();
    const myGen = this.gen;
    const text = this.passages[this.index];
    if (text == null) { this.setState('idle'); this.o.onFinished(); return; }
    const u = new SpeechSynthesisUtterance(text);
    const v = this.o.getVoice();
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = this.o.getRate();
    u.volume = this.o.getVolume();
    u.pitch = 1.04; // a touch of lift keeps the delivery lively
    u.onstart = () => { if (myGen === this.gen) { this.retries = 0; } };
    u.onend = () => {
      if (myGen !== this.gen) return;
      this.index++;
      if (this.index >= this.passages.length) { this.index = this.passages.length - 1; this.setState('idle'); this.o.onFinished(); return; }
      this.speakCurrent();
    };
    u.onerror = (e) => {
      if (myGen !== this.gen) return;
      const err = (e as SpeechSynthesisErrorEvent).error;
      if (err === 'canceled' || err === 'interrupted') return;
      if (this.retries < 2) { this.retries++; window.setTimeout(() => { if (myGen === this.gen) this.speakCurrent(); }, 250); return; }
      this.setState('idle');
      this.o.onError(`Speech stopped (${err}). Try a different voice in the list.`);
    };
    this.o.onPassage(this.index, text);
    this.setState('playing');
    window.speechSynthesis.speak(u);
  }

  /** Pause = stop speaking and remember the passage (reliable on every browser, incl. Android). */
  pause() {
    if (this.state !== 'playing') return;
    this.cancelSpeech();
    this.setState('paused');
  }
  resume() {
    if (this.state === 'paused') this.speakCurrent();
  }
  stop() {
    this.cancelSpeech();
    this.setState('idle');
  }
  next(): boolean {
    if (this.index + 1 >= this.passages.length) return false;
    this.index++;
    if (this.state === 'playing') this.speakCurrent(); else this.o.onPassage(this.index, this.passages[this.index]);
    return true;
  }
  prev(): boolean {
    if (this.index <= 0) return false;
    this.index--;
    if (this.state === 'playing') this.speakCurrent(); else this.o.onPassage(this.index, this.passages[this.index]);
    return true;
  }
  /** Apply a new voice/speed immediately. */
  refresh() { if (this.state === 'playing') this.speakCurrent(); }
  destroy() { this.cancelSpeech(); }
}
