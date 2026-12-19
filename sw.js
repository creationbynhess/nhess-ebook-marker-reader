/* NHESS'S EBOOK MARKER & READER - Service Worker
 *
 * Two caches, both under this app's own folder (works on a GitHub Pages sub-folder because everything is relative to this file):
 *   nhess-shell-<version>   the app itself (pages, scripts, styles, icons, PDF reader). Replaced when a new version is published.
 *   nhess-ocr-<version>     the text-recognition (OCR) engine and language data. Only replaced when those files change,
 *                           so app updates do not make people download ~20 MB again.
 * Nothing here touches IndexedDB, so books, progress, highlights and bookmarks are never deleted by an update.
 * The service worker reports its progress to the open pages (messages of type "nhess-sw").
 */
// The build step replaces the text below with the app version, so this file changes byte-for-byte with every release
// (browsers only look for a new service worker when this file itself changes).
const BUILD = '__BUILD__';
const SHELL = 'nhess-shell-';
const OCR = 'nhess-ocr-';
const SCOPE = new URL('./', self.location).href;
const abs = (f) => new URL(f, SCOPE).href;

async function loadManifest() {
  const meta = await caches.open('nhess-meta'); // not deleted by updates; lets the status work offline too
  try {
    const res = await fetch(abs('sw-manifest.json'), { cache: 'no-store' });
    if (!res.ok) throw new Error('manifest ' + res.status);
    await meta.put(abs('sw-manifest.json'), res.clone());
    return await res.json();
  } catch (e) {
    const saved = await meta.match(abs('sw-manifest.json'));
    if (saved) return saved.json();
    throw e;
  }
}

async function say(msg) {
  const all = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const c of all) c.postMessage({ type: 'nhess-sw', ...msg });
}

/** Fetch every url into the cache, skipping ones already there. Reports progress. Returns how many are stored. */
async function fill(cache, urls, phase) {
  let done = 0;
  const total = urls.length;
  await say({ phase, state: 'working', done, total });
  const queue = [...urls];
  const worker = async () => {
    while (queue.length) {
      const u = queue.shift();
      try {
        if (!(await cache.match(u))) {
          const r = await fetch(u, { cache: 'reload' });
          if (r.ok) await cache.put(u, r);
        }
      } catch (_) { /* offline or blocked: runtime caching retries when the file is used */ }
      done++;
      if (done % 4 === 0 || done === total) await say({ phase, state: 'working', done, total });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  let stored = 0;
  for (const u of urls) if (await cache.match(u)) stored++;
  await say({ phase, state: stored === total ? 'ready' : 'partial', done: stored, total });
  return stored;
}

async function prefetchOcr(manifest) {
  const urls = (manifest.ocr || []).map(abs);
  if (!urls.length) { await say({ phase: 'ocr', state: 'none', done: 0, total: 0 }); return; }
  const cache = await caches.open(OCR + manifest.ocrVersion);
  await fill(cache, urls, 'ocr');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const manifest = await loadManifest();
    const cache = await caches.open(SHELL + manifest.version);
    await fill(cache, ['./', ...manifest.files].map(abs), 'shell');
    // the engine downloads in the background; the app is already usable offline without it
    event.waitUntil(prefetchOcr(manifest).catch(() => {}));
    // no skipWaiting here: the app offers "Update" so a page is never swapped while someone is reading
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const m = await loadManifest().catch(() => null);
    const names = await caches.keys();
    await Promise.all(names.filter((n) => {
      if (n.startsWith(SHELL)) return !m || n !== SHELL + m.version;
      if (n.startsWith(OCR)) return !m || n !== OCR + m.ocrVersion;
      return false;
    }).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function status() {
  const m = await loadManifest().catch(() => null);
  if (!m) return { phase: 'shell', state: 'unknown' };
  const shell = await caches.open(SHELL + m.version);
  let have = 0;
  for (const f of ['./', ...m.files]) if (await shell.match(abs(f))) have++;
  const total = m.files.length + 1;
  const ocrUrls = (m.ocr || []).map(abs);
  let ocrHave = 0;
  if (ocrUrls.length) { const oc = await caches.open(OCR + m.ocrVersion); for (const u of ocrUrls) if (await oc.match(u)) ocrHave++; }
  return { phase: 'status', version: m.version, shell: { done: have, total }, ocr: { done: ocrHave, total: ocrUrls.length } };
}

self.addEventListener('message', (event) => {
  const d = event.data;
  if (d === 'SKIP_WAITING') self.skipWaiting();
  else if (d === 'GET_STATUS') event.waitUntil(status().then((s) => say({ ...s, type: 'nhess-sw' })));
  else if (d === 'PREFETCH_OCR') event.waitUntil(loadManifest().then(prefetchOcr).then(status).then((s) => say(s)).catch(() => {}));
});

async function findCached(req) {
  const names = (await caches.keys()).filter((n) => n.startsWith(SHELL) || n.startsWith(OCR));
  for (const n of names.sort().reverse()) {
    const hit = await (await caches.open(n)).match(req);
    if (hit) return hit;
  }
  return undefined;
}
async function newestShell() {
  const names = (await caches.keys()).filter((n) => n.startsWith(SHELL)).sort().reverse();
  return names[0] ? caches.open(names[0]) : null;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (url.pathname.endsWith('/sw-manifest.json') || url.pathname.endsWith('/sw.js')) return; // always fresh from the network

  event.respondWith((async () => {
    // page loads: serve the saved app at once (works offline), refresh it quietly when online
    if (req.mode === 'navigate') {
      const shell = (await findCached(abs('./'))) || (await findCached(req));
      const refresh = fetch(req).then(async (r) => { if (r.ok) { const c = await newestShell(); if (c) c.put(abs('./'), r.clone()); } return r; }).catch(() => undefined);
      if (shell) return shell;
      return (await refresh) || new Response('<h1>Offline</h1><p>Open this app once with internet so it can save itself, then it works without internet.</p>', { status: 503, headers: { 'content-type': 'text/html' } });
    }
    // files: saved copy first, then the network (and remember it)
    const cached = await findCached(req);
    if (cached) return cached;
    try {
      const r = await fetch(req);
      if (r.ok) {
        const isOcr = url.pathname.includes('/ocr/');
        const names = (await caches.keys()).filter((n) => n.startsWith(isOcr ? OCR : SHELL)).sort().reverse();
        if (names[0]) (await caches.open(names[0])).put(req, r.clone());
      }
      return r;
    } catch (e) {
      return new Response('', { status: 504, statusText: 'Offline and not saved yet' });
    }
  })());
});
