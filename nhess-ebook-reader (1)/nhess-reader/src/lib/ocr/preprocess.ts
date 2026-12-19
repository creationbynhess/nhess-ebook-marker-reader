/**
 * Image clean-up before recognition. Everything runs on a canvas in the browser; the original file is untouched.
 * Steps: size normalisation (low-resolution scans are enlarged), straightening (small skew), grayscale +
 * contrast stretch, and a light sharpen. Page rotation by 90/180 degrees is NOT detected.
 */
export interface PrepOptions { deskew: boolean; contrast: boolean; sharpen: boolean }
export const DEFAULT_PREP: PrepOptions = { deskew: true, contrast: true, sharpen: true };

const TARGET_LONG = 2600, MIN_LONG = 1800, MAX_SCALE_UP = 3;

function make(w: number, h: number): HTMLCanvasElement { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

/** Draw any source into a canvas whose long side is close to ~2600px (enlarging small scans, shrinking huge ones). */
export function normalizeSize(src: CanvasImageSource, w: number, h: number, steps: string[]): HTMLCanvasElement {
  const long = Math.max(w, h);
  let scale = 1;
  if (long < MIN_LONG) { scale = Math.min(MAX_SCALE_UP, TARGET_LONG / long); steps.push(`enlarged ${scale.toFixed(1)}x (low resolution)`); }
  else if (long > 3400) { scale = TARGET_LONG / long; steps.push('reduced (very large image)'); }
  const c = make(w * scale, h * scale);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Estimate page skew (degrees, -4..4) from how "stripy" the horizontal text-line profile is. */
export function estimateSkew(c: HTMLCanvasElement): number {
  const sw = 480, sh = Math.max(1, Math.round((c.height / c.width) * sw));
  const small = make(sw, sh); const g = small.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, sw, sh); g.drawImage(c, 0, 0, sw, sh);
  const base = g.getImageData(0, 0, sw, sh).data;
  let mean = 0; for (let i = 0; i < base.length; i += 4) mean += base[i]; mean /= base.length / 4;
  const thr = mean * 0.8;
  const rot = make(sw, sh); const rg = rot.getContext('2d', { willReadFrequently: true })!;
  let best = 0, bestScore = -1;
  for (let a = -4; a <= 4.01; a += 0.5) {
    rg.fillStyle = '#fff'; rg.fillRect(0, 0, sw, sh);
    rg.save(); rg.translate(sw / 2, sh / 2); rg.rotate((a * Math.PI) / 180); rg.drawImage(small, -sw / 2, -sh / 2); rg.restore();
    const d = rg.getImageData(0, 0, sw, sh).data;
    const rows = new Float64Array(sh);
    for (let y = 0; y < sh; y++) { let s = 0; for (let x = 0; x < sw; x++) if (d[(y * sw + x) * 4] < thr) s++; rows[y] = s; }
    let m = 0; for (const r of rows) m += r; m /= sh;
    let v = 0; for (const r of rows) v += (r - m) * (r - m);
    if (v > bestScore * 1.002) { bestScore = v; best = a; } // tiny bias toward 0 when scores tie
    if (a === 0 && bestScore < 0) { bestScore = v; best = 0; }
  }
  return -best; // rotate the page by this much to straighten it
}

function rotated(c: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  const out = make(c.width, c.height); const g = out.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
  g.translate(out.width / 2, out.height / 2); g.rotate((deg * Math.PI) / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
  return out;
}

function grayContrastSharpen(c: HTMLCanvasElement, contrast: boolean, sharpen: boolean, steps: string[]) {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, c.width, c.height); const d = img.data; const n = c.width * c.height;
  const gray = new Uint8ClampedArray(n); const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < n; i++, p += 4) { const v = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000 | 0; gray[i] = v; hist[v]++; }
  if (contrast) {
    let lo = 0, hi = 255, acc = 0;
    while (lo < 255 && acc + hist[lo] < n * 0.01) acc += hist[lo++];
    acc = 0; while (hi > 0 && acc + hist[hi] < n * 0.01) acc += hist[hi--];
    if (hi - lo > 20) { const k = 255 / (hi - lo); for (let i = 0; i < n; i++) gray[i] = Math.max(0, Math.min(255, (gray[i] - lo) * k)); steps.push('contrast stretched'); }
  }
  let out = gray;
  if (sharpen) {
    const w = c.width, h = c.height; out = new Uint8ClampedArray(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { out[i] = gray[i]; continue; }
      out[i] = 5 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
    }
    steps.push('sharpened');
  }
  for (let i = 0, p = 0; i < n; i++, p += 4) { d[p] = d[p + 1] = d[p + 2] = out[i]; d[p + 3] = 255; }
  g.putImageData(img, 0, 0);
}

export function preprocess(src: CanvasImageSource, w: number, h: number, opts: PrepOptions = DEFAULT_PREP): { canvas: HTMLCanvasElement; steps: string[]; angle: number } {
  const steps: string[] = [];
  let applied = 0;
  let c = normalizeSize(src, w, h, steps);
  if (opts.deskew) {
    const a = estimateSkew(c);
    if (Math.abs(a) >= 0.75) { c = rotated(c, a); applied = a; steps.push(`straightened ${a > 0 ? '+' : ''}${a.toFixed(1)}°`); }
  }
  if (opts.contrast || opts.sharpen) grayContrastSharpen(c, opts.contrast, opts.sharpen, steps);
  return { canvas: c, steps, angle: applied };
}
