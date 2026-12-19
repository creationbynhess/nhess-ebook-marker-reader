/**
 * Welcome music: a calm, original ambient piece generated live with the Web Audio API.
 * No audio files, no downloads, no copyright, works offline. Slow warm pads, a soft bass and gentle
 * plucked notes through a long reverb.
 *
 * Browsers do not allow sound before the person touches the page, so it starts on the first tap, click or key.
 * It fades out while reading a book and whenever a voice is speaking (Read Aloud, translation), and it
 * pauses when the tab is hidden. It can be turned off or turned down at any time.
 */
const NOTE = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
// C major 9 -> A minor 9 -> F major 9 -> G 6/9 (MIDI numbers). Each chord: bass, pad voices, arpeggio pool.
const CHORDS: { bass: number; pad: number[]; arp: number[] }[] = [
  { bass: 36, pad: [55, 59, 62, 64, 71], arp: [72, 76, 79, 83, 86, 79, 76, 74] },
  { bass: 33, pad: [57, 60, 64, 67, 71], arp: [72, 76, 79, 81, 84, 81, 76, 72] },
  { bass: 29, pad: [57, 60, 64, 67, 72], arp: [72, 76, 77, 81, 84, 81, 77, 76] },
  { bass: 31, pad: [55, 59, 62, 64, 69], arp: [71, 74, 76, 79, 83, 79, 76, 74] },
];
const CHORD_SECONDS = 8;
const MAX_LEVEL = 0.32; // loudest the music ever gets (the volume slider scales this)

function makeReverb(ctx: BaseAudioContext, seconds = 4): ConvolverNode {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = rnd() * Math.pow(1 - i / len, 2.6); }
  const cv = ctx.createConvolver(); cv.buffer = buf; return cv;
}

/** Builds the sound chain and returns its input plus a function that plays one chord at a time. */
export function buildScore(ctx: BaseAudioContext, out: AudioNode) {
  const input = ctx.createGain();
  const dry = ctx.createGain(); dry.gain.value = 0.7;
  const wet = ctx.createGain(); wet.gain.value = 0.55;
  const reverb = makeReverb(ctx);
  const echo = ctx.createDelay(1); echo.delayTime.value = 0.75;
  const fb = ctx.createGain(); fb.gain.value = 0.32;
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.05; comp.release.value = 0.4;
  input.connect(dry); input.connect(reverb); input.connect(echo);
  echo.connect(fb); fb.connect(echo); echo.connect(reverb);
  reverb.connect(wet); dry.connect(tone); wet.connect(tone); tone.connect(comp); comp.connect(out);

  const voice = (freq: number, t: number, dur: number, peak: number, type: OscillatorType, attack: number, release: number, detune = 0, lp = 1800) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + Math.max(attack, dur - release)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(input); o.start(t); o.stop(t + dur + 0.05);
  };
  const pluck = (freq: number, t: number, peak: number) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = freq * 2; 
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    const g2 = ctx.createGain(); g2.gain.value = 0.18;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(input); o.start(t); o2.start(t); o.stop(t + 2.5); o2.stop(t + 2.5);
  };

  /** Schedule chord number `n` (any integer, wraps around the progression) starting at time `t`. */
  const chord = (n: number, t: number) => {
    const c = CHORDS[((n % CHORDS.length) + CHORDS.length) % CHORDS.length];
    voice(NOTE(c.bass), t, CHORD_SECONDS + 2, 0.16, 'sine', 2.2, 3.2, 0, 400);
    voice(NOTE(c.bass + 12), t, CHORD_SECONDS + 2, 0.05, 'sine', 3, 3.2, 0, 600);
    c.pad.forEach((m, i) => {
      voice(NOTE(m), t, CHORD_SECONDS + 3, 0.05, 'triangle', 2.8, 3.8, -6 + i * 3, 1400);
      voice(NOTE(m), t, CHORD_SECONDS + 3, 0.035, 'sine', 3.2, 3.8, 5 - i * 2, 2000);
    });
    // slow, uneven arpeggio: a note about every 1.0 s with small human timing shifts
    for (let i = 0; i < CHORD_SECONDS; i++) {
      if ((i * 7 + n * 3) % 5 === 4) continue; // leave a few gaps, so it breathes
      const m = c.arp[(i + n) % c.arp.length];
      pluck(NOTE(m), t + i + 0.35 + ((i * 37 + n * 11) % 9) * 0.03, 0.04 + ((i + n) % 3) * 0.008);
    }
  };
  return { input, chord };
}

type Listener = () => void;

class Music {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer = 0;
  private sleepTimer = 0;
  private nextChord = 0;
  private chordNo = 0;
  private unlockedBy: 'none' | 'gesture' = 'none';
  private enabled = true;
  private volume = 0.5;
  private reading = false;
  private speaking = false;
  private hidden = false;
  private listeners = new Set<Listener>();
  private bound = false;

  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  private emit() { this.listeners.forEach((l) => l()); }
  /** What the interface needs to show: is sound actually playing right now? */
  get playing() { return !!this.ctx && this.ctx.state === 'running' && this.target() > 0; }
  get waiting() { return this.enabled && !this.reading && this.unlockedBy === 'none'; }
  /** Current target loudness (0 when muted / reading / speaking). Exposed for tests. */
  target() { return this.enabled && !this.reading && !this.speaking && !this.hidden ? this.volume * MAX_LEVEL : 0; }
  get state() { return { ctx: this.ctx?.state ?? 'none', target: this.target(), gain: this.master?.gain.value ?? 0, chords: this.chordNo, enabled: this.enabled, reading: this.reading, speaking: this.speaking }; }

  /** Call once at start-up. Safe to call again. */
  init(enabled: boolean, volume: number) {
    this.enabled = enabled; this.volume = volume;
    if (this.bound || typeof window === 'undefined') { this.apply(); return; }
    this.bound = true;
    (window as unknown as { __nhessMusicState?: () => unknown }).__nhessMusicState = () => this.state; // read-only status for automated tests
    const unlock = () => {
      this.unlockedBy = 'gesture';
      ['pointerdown', 'keydown', 'touchend'].forEach((e) => window.removeEventListener(e, unlock, true));
      this.apply(); this.emit();
    };
    ['pointerdown', 'keydown', 'touchend'].forEach((e) => window.addEventListener(e, unlock, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', () => { this.hidden = document.hidden; this.apply(); });
    // voices (Read Aloud, translation Listen) have priority: poll, because speechSynthesis has no global event
    window.setInterval(() => {
      const s = 'speechSynthesis' in window && window.speechSynthesis.speaking;
      if (s !== this.speaking) { this.speaking = s; this.apply(); }
    }, 400);
    this.apply();
  }

  configure(enabled: boolean, volume: number) { this.enabled = enabled; this.volume = volume; this.apply(); this.emit(); }
  setReading(reading: boolean) { if (reading !== this.reading) { this.reading = reading; this.apply(); this.emit(); } }

  private ensureContext() {
    if (this.ctx) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);
    this.score = buildScore(this.ctx, this.master);
  }
  private score: ReturnType<typeof buildScore> | null = null;

  private apply() {
    const want = this.target();
    if (want > 0 && this.unlockedBy === 'gesture') {
      this.ensureContext();
      const ctx = this.ctx; if (!ctx || !this.master) return;
      void ctx.resume().catch(() => undefined);
      if (!this.timer) {
        this.nextChord = ctx.currentTime + 0.15;
        this.timer = window.setInterval(() => this.tick(), 500);
        this.tick();
      }
    }
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(want, t, want > 0 ? 1.2 : 0.7); // soft fade in, quicker fade out
    }
    // nothing audible for a while: stop scheduling and let the audio hardware sleep
    if (want === 0 && this.timer && (this.hidden || !this.enabled)) {
      // let the fade-out finish, then stop scheduling and let the audio hardware sleep
      window.clearTimeout(this.sleepTimer);
      this.sleepTimer = window.setTimeout(() => {
        if (this.target() === 0 && (this.hidden || !this.enabled)) { window.clearInterval(this.timer); this.timer = 0; void this.ctx?.suspend().catch(() => undefined); }
      }, 3500);
    } else if (want > 0) window.clearTimeout(this.sleepTimer);
    if (want > 0 && this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    this.emit();
  }

  private tick() {
    const ctx = this.ctx; if (!ctx || !this.score) return;
    while (this.nextChord < ctx.currentTime + 6) { this.score.chord(this.chordNo++, this.nextChord); this.nextChord += CHORD_SECONDS; }
  }
}

export const music = new Music();

/** Renders `seconds` of the score offline (used by tests to check level and clipping without speakers). */
export async function renderPreview(seconds = 20, sampleRate = 22050): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, Math.floor(seconds * sampleRate), sampleRate);
  const master = ctx.createGain(); master.gain.value = 0.5 * MAX_LEVEL; master.connect(ctx.destination);
  const s = buildScore(ctx, master);
  for (let n = 0; n * CHORD_SECONDS < seconds; n++) s.chord(n, n * CHORD_SECONDS);
  const buf = await ctx.startRendering();
  return buf.getChannelData(0);
}
