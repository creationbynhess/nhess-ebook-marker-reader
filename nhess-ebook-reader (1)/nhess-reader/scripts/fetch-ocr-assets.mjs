/**
 * Copies the text-recognition (OCR) engine into public/ocr/ so the app serves it from its own folder
 * (no CDN, works offline after first use). Runs automatically after "npm install".
 *
 *   public/ocr/worker.min.js        Tesseract.js worker
 *   public/ocr/core/*               WebAssembly engine files
 *   public/ocr/lang/<code>.traineddata.gz   language data (English, Filipino)
 *
 * It never stops the install: if something is missing it prints what to do and the app still builds
 * (OCR then shows a clear message instead of working).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT = 'public/ocr';
const LANGS = ['eng', 'fil'];
const nm = (...p) => path.join('node_modules', ...p);
const mkdir = (d) => fs.mkdirSync(d, { recursive: true });
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);

try {
  if (!fs.existsSync(nm('tesseract.js'))) { console.log('[ocr] tesseract.js is not installed yet; run "npm install" first. Skipping.'); process.exit(0); }
  mkdir(OUT + '/core'); mkdir(OUT + '/lang');

  const worker = [nm('tesseract.js', 'dist', 'worker.min.js')].find((f) => fs.existsSync(f));
  if (worker) fs.copyFileSync(worker, OUT + '/worker.min.js'); else console.log('[ocr] worker.min.js not found in tesseract.js');

  const coreDir = nm('tesseract.js-core');
  const core = fs.existsSync(coreDir) ? fs.readdirSync(coreDir).filter((f) => /^tesseract-core.*\.(js|wasm)$/.test(f)) : [];
  core.forEach((f) => fs.copyFileSync(path.join(coreDir, f), path.join(OUT, 'core', f)));
  if (!core.length) console.log('[ocr] tesseract.js-core files not found');

  for (const l of LANGS) {
    const dest = `${OUT}/lang/${l}.traineddata.gz`;
    if (fs.existsSync(dest)) continue;
    const found = walk(nm('@tesseract.js-data', l)).filter((f) => f.endsWith(`${l}.traineddata.gz`));
    const pick = found.find((f) => f.includes('4.0.0_best_int')) ?? found[0];
    if (pick) { fs.copyFileSync(pick, dest); continue; }
    try { // fallback: download the official "fast" model once, at install time
      const res = await fetch(`https://github.com/tesseract-ocr/tessdata_fast/raw/main/${l}.traineddata`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      fs.writeFileSync(dest, zlib.gzipSync(Buffer.from(await res.arrayBuffer())));
    } catch (e) { console.log(`[ocr] could not get language data for "${l}" (${e.message}). OCR for that language will not work until it is placed at ${dest}`); }
  }
  const ok = fs.existsSync(OUT + '/worker.min.js') && core.length && fs.existsSync(`${OUT}/lang/eng.traineddata.gz`);
  console.log(ok ? '[ocr] OCR files are ready in public/ocr' : '[ocr] OCR files are incomplete; see messages above.');
} catch (e) {
  console.log('[ocr] setup skipped:', e.message);
}
