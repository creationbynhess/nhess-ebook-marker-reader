/**
 * Turns other document formats into a small EPUB in memory, so they open in the same reflowable reader
 * (highlights, notes, bookmarks, Read Aloud, translation and progress all work unchanged).
 *
 * The ORIGINAL file is what gets stored in the library and in backups. The EPUB made here is temporary
 * and is rebuilt every time the book opens, so nothing is ever silently replaced.
 *
 * Supported: TXT, Markdown, HTML, RTF, DOCX, and single images (JPG/PNG/WEBP).
 * Not possible in a browser without a heavy converter: legacy .doc (binary) and TIFF.
 */
import JSZip from 'jszip';

export type SourceKind = 'txt' | 'md' | 'html' | 'rtf' | 'docx' | 'image';

export const SOURCE_EXTENSIONS: Record<string, SourceKind> = {
  txt: 'txt', text: 'txt', md: 'md', markdown: 'md', html: 'html', htm: 'html', xhtml: 'html',
  rtf: 'rtf', docx: 'docx', jpg: 'image', jpeg: 'image', png: 'image', webp: 'image',
};
export const ACCEPT_ATTR = '.pdf,.epub,.txt,.md,.markdown,.html,.htm,.xhtml,.rtf,.docx,.doc,.jpg,.jpeg,.png,.webp,.tif,.tiff';

export function extOf(name: string): string { const m = /\.([a-z0-9]+)$/i.exec(name); return m ? m[1].toLowerCase() : ''; }

/** Friendly explanation for formats that cannot be opened in a browser. Returns null when supported. */
export function unsupportedReason(ext: string): string | null {
  if (ext === 'doc') return 'Old Word (.doc) files can’t be read inside a browser. Open it in Word or Google Docs and save it as DOCX (or PDF), then add it again.';
  if (ext === 'tif' || ext === 'tiff') return 'TIFF images can’t be displayed by most browsers. Convert it to PNG, JPG or PDF first, then add it again.';
  return null;
}

export interface Converted { blob: Blob; title: string; author: string; textLength: number }

interface Media { name: string; data: Uint8Array | ArrayBuffer; }
interface Parsed { title: string; author: string; body: HTMLElement; media: Media[] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function decodeText(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u.subarray(2));
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(u); }
}

function div(html = ''): HTMLElement { const d = document.createElement('div'); d.innerHTML = html; return d; }

// ------------------------------------------------------------------ TXT
const CHAPTER_RE = /^(chapter|part|book|prologue|epilogue|preface|foreword|introduction|afterword|appendix)\b[^\n]{0,70}$/i;
const SECTION_RE = /^(section|act|scene|canto|lesson|unit)\b[^\n]{0,70}$/i;

function isAllCapsHeading(s: string) {
  const letters = s.replace(/[^A-Za-z]/g, '');
  return letters.length >= 3 && s.length <= 60 && s === s.toUpperCase() && !/[.!?]$/.test(s) && /^[A-Z0-9 ,:'’\-–—&]+$/.test(s);
}

function parseTxt(text: string, fileName: string): Parsed {
  const body = document.createElement('div');
  const paras = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).map((p) => p.replace(/[ \t]+$/gm, '').replace(/^\n+|\n+$/g, '')).filter((p) => p.trim());
  for (const raw of paras) {
    const lines = raw.split('\n');
    // "Title\n=====" style underline headings
    if (lines.length === 2 && /^(=+|-+|\*{3,})\s*$/.test(lines[1]) && lines[0].trim()) { const h = document.createElement('h1'); h.textContent = lines[0].trim(); body.appendChild(h); continue; }
    if (lines.length === 1) {
      const t = lines[0].trim();
      if (CHAPTER_RE.test(t) && t.length < 80) { const h = document.createElement('h1'); h.textContent = t; body.appendChild(h); continue; }
      if (SECTION_RE.test(t) || isAllCapsHeading(t)) { const h = document.createElement('h2'); h.textContent = t; body.appendChild(h); continue; }
    }
    const p = document.createElement('p');
    const avg = lines.reduce((a, l) => a + l.trim().length, 0) / lines.length;
    if (lines.length > 1 && avg < 42) { // verse, addresses, lists: keep the line breaks
      lines.forEach((l, i) => { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(l.trim())); });
    } else p.textContent = lines.map((l) => l.trim()).join(' ').replace(/\s{2,}/g, ' '); // hard-wrapped text: re-flow
    body.appendChild(p);
  }
  return { title: fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(), author: '', body, media: [] };
}

// ------------------------------------------------------------------ Markdown (small, safe subset)
function inlineMd(s: string): string {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>');
  t = t.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>').replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1'); // images are not fetched
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  return t;
}

function parseMarkdown(text: string, fileName: string): Parsed {
  const lines = text.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').split('\n');
  let html = '', i = 0, title = '';
  const isBlank = (l: string) => !l.trim();
  while (i < lines.length) {
    const l = lines[i];
    if (isBlank(l)) { i++; continue; }
    let m: RegExpExecArray | null;
    if (/^```|^~~~/.test(l)) { const buf: string[] = []; i++; while (i < lines.length && !/^```|^~~~/.test(lines[i])) buf.push(lines[i++]); i++; html += `<pre><code>${esc(buf.join('\n'))}</code></pre>`; continue; }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) { const n = m[1].length; if (!title && n === 1) title = m[2].replace(/[*_`]/g, ''); html += `<h${n}>${inlineMd(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { html += '<hr/>'; i++; continue; }
    if (i + 1 < lines.length && /^(=+|-+)\s*$/.test(lines[i + 1]) && !/^[-*+]\s|^\d+[.)]\s/.test(l)) { const n = lines[i + 1].startsWith('=') ? 1 : 2; if (!title && n === 1) title = l.trim(); html += `<h${n}>${inlineMd(l.trim())}</h${n}>`; i += 2; continue; }
    if (/^>\s?/.test(l)) { const buf: string[] = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, '')); html += `<blockquote><p>${inlineMd(buf.join(' '))}</p></blockquote>`; continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]/.test(l); const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')); i++; while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items[items.length - 1] += ' ' + lines[i++].trim(); }
      html += `<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${inlineMd(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`; continue;
    }
    if (l.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(l); i += 2; const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && !isBlank(lines[i])) rows.push(cells(lines[i++]));
      html += `<table><thead><tr>${head.map((c) => `<th>${inlineMd(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`; continue;
    }
    const buf: string[] = [];
    while (i < lines.length && !isBlank(lines[i]) && !/^(#{1,6}\s|```|~~~|>\s?|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) buf.push(lines[i++].trim());
    if (!buf.length) { buf.push(lines[i++].trim()); }
    html += `<p>${inlineMd(buf.join(' '))}</p>`;
  }
  return { title: title || fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(), author: '', body: div(html), media: [] };
}

// ------------------------------------------------------------------ HTML
function parseHtml(text: string, fileName: string): Parsed {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const title = (doc.querySelector('title')?.textContent ?? '').trim();
  const author = doc.querySelector('meta[name="author" i]')?.getAttribute('content')?.trim() ?? '';
  const body = document.createElement('div');
  Array.from(doc.body.childNodes).forEach((n) => body.appendChild(document.importNode(n, true)));
  body.querySelectorAll('script,style,link,meta,iframe,object,embed,form,input,button,select,textarea,audio,video,noscript,svg,canvas,img,picture').forEach((n) => n.remove());
  return { title: title || fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(), author, body, media: [] };
}

// ------------------------------------------------------------------ RTF
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'pict', 'object', 'fldinst', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'private', 'revtbl', 'filetbl', 'footnote']);
const RTF_CHARS: Record<string, string> = { bullet: '•', endash: '–', emdash: '—', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', tab: '\t', emspace: ' ', enspace: ' ', '~': ' ', _: '-' };

function parseRtf(text: string, fileName: string): Parsed {
  const cp = new TextDecoder('windows-1252');
  interface St { skip: boolean; b: boolean; i: boolean; u: boolean; uc: number }
  let st: St = { skip: false, b: false, i: false, u: false, uc: 1 };
  const stack: St[] = [];
  const paras: string[] = [];
  let cur = '', open = '', skipChars = 0;
  const flushRun = () => { /* runs are written directly into cur */ };
  const tagFor = (s: St) => (s.b ? 'b' : '') + (s.i ? 'i' : '') + (s.u ? 'u' : '');
  const emit = (t: string) => {
    if (st.skip || !t) return;
    const tag = tagFor(st);
    const want = tag;
    if (want !== open) { cur += closeTags(open); open = ''; cur += openTags(want); open = want; }
    cur += esc(t);
  };
  const openTags = (t: string) => t.split('').map((c) => `<${c === 'b' ? 'strong' : c === 'i' ? 'em' : 'u'}>`).join('');
  const closeTags = (t: string) => t.split('').reverse().map((c) => `</${c === 'b' ? 'strong' : c === 'i' ? 'em' : 'u'}>`).join('');
  const endPara = () => { cur += closeTags(open); open = ''; if (cur.replace(/<[^>]+>/g, '').trim()) paras.push(cur); cur = ''; };
  void flushRun;

  let i = 0; const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '{') { stack.push({ ...st }); i++; continue; }
    if (c === '}') { cur += closeTags(open); open = ''; st = stack.pop() ?? st; i++; continue; }
    if (c === '\\') {
      const nx = text[i + 1];
      if (nx === '\\' || nx === '{' || nx === '}') { if (skipChars > 0) skipChars--; else emit(nx); i += 2; continue; }
      if (nx === '\n' || nx === '\r') { endPara(); i += 2; continue; }
      if (nx === "'") { const hex = text.slice(i + 2, i + 4); if (skipChars > 0) skipChars--; else emit(cp.decode(Uint8Array.of(parseInt(hex, 16) || 63))); i += 4; continue; }
      if (nx === '*') { // ignorable destination: skip the whole group
        st.skip = true; i += 2; continue;
      }
      if (nx === '~' || nx === '_') { emit(RTF_CHARS[nx]); i += 2; continue; }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(text.slice(i, i + 40));
      if (!m) { i += 2; continue; }
      i += m[0].length;
      const w = m[1], num = m[2] === undefined ? null : parseInt(m[2], 10);
      if (RTF_SKIP.has(w)) { st.skip = true; continue; }
      switch (w) {
        case 'par': case 'sect': case 'page': endPara(); break;
        case 'line': if (!st.skip) { cur += closeTags(open); open = ''; cur += '<br/>'; } break;
        case 'tab': emit('\t'); break;
        case 'b': st.b = num !== 0; break;
        case 'i': st.i = num !== 0; break;
        case 'ul': st.u = num !== 0; break;
        case 'ulnone': st.u = false; break;
        case 'plain': st.b = st.i = st.u = false; break;
        case 'pard': break;
        case 'uc': st.uc = num ?? 1; break;
        case 'u': { let cp16 = num ?? 63; if (cp16 < 0) cp16 += 65536; emit(String.fromCharCode(cp16)); skipChars = st.uc; break; }
        default: if (w in RTF_CHARS) emit(RTF_CHARS[w]);
      }
      continue;
    }
    if (c === '\n' || c === '\r') { i++; continue; }
    if (skipChars > 0) { skipChars--; i++; continue; }
    // plain run of text
    let j = i; while (j < n && text[j] !== '\\' && text[j] !== '{' && text[j] !== '}' && text[j] !== '\n' && text[j] !== '\r') j++;
    emit(text.slice(i, j)); i = j;
  }
  endPara();
  const body = div(paras.map((p) => `<p>${p}</p>`).join(''));
  return { title: fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(), author: '', body, media: [] };
}

// ------------------------------------------------------------------ DOCX
const isOn = (el: Element | undefined | null) => { if (!el) return false; const v = el.getAttribute('w:val') ?? el.getAttribute('val'); return v !== '0' && v !== 'false' && v !== 'none'; };
const kids = (el: Element) => Array.from(el.children);
const child = (el: Element, name: string) => kids(el).find((k) => k.localName === name);

async function parseDocx(buf: ArrayBuffer, fileName: string): Promise<Parsed> {
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('This DOCX has no document body');
  const xml = (t: string) => new DOMParser().parseFromString(t, 'application/xml');
  const doc = xml(await docFile.async('string'));
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This DOCX is damaged');

  // relationships (links, images)
  const rels = new Map<string, { target: string; external: boolean }>();
  const relFile = zip.file('word/_rels/document.xml.rels');
  if (relFile) for (const r of Array.from(xml(await relFile.async('string')).getElementsByTagName('Relationship'))) {
    rels.set(r.getAttribute('Id') ?? '', { target: r.getAttribute('Target') ?? '', external: r.getAttribute('TargetMode') === 'External' });
  }
  // style id -> name (to detect headings and titles)
  const styleNames = new Map<string, string>();
  const stFile = zip.file('word/styles.xml');
  if (stFile) for (const s of Array.from(xml(await stFile.async('string')).getElementsByTagName('w:style'))) {
    const nm = child(s, 'name')?.getAttribute('w:val'); const id = s.getAttribute('w:styleId');
    if (id && nm) styleNames.set(id, nm.toLowerCase());
  }
  // numbering: is a list bulleted or numbered?
  const ordered = new Map<string, boolean>();
  const numFile = zip.file('word/numbering.xml');
  if (numFile) {
    const nd = xml(await numFile.async('string'));
    const abs = new Map<string, boolean>();
    for (const a of Array.from(nd.getElementsByTagName('w:abstractNum'))) {
      const lvl = Array.from(a.getElementsByTagName('w:lvl')).find((l) => l.getAttribute('w:ilvl') === '0');
      abs.set(a.getAttribute('w:abstractNumId') ?? '', (child(lvl ?? a, 'numFmt')?.getAttribute('w:val') ?? 'bullet') !== 'bullet');
    }
    for (const nm of Array.from(nd.getElementsByTagName('w:num'))) {
      ordered.set(nm.getAttribute('w:numId') ?? '', abs.get(child(nm, 'abstractNumId')?.getAttribute('w:val') ?? '') ?? false);
    }
  }

  const media: Media[] = []; const mediaByTarget = new Map<string, string>();
  const imageFor = async (rid: string): Promise<string> => {
    const r = rels.get(rid); if (!r || r.external) return '';
    const path = r.target.startsWith('/') ? r.target.slice(1) : 'word/' + r.target;
    const ext = (path.split('.').pop() ?? '').toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return '';
    if (mediaByTarget.has(path)) return mediaByTarget.get(path)!;
    const f = zip.file(path); if (!f) return '';
    const name = `media/img${media.length + 1}.${ext}`;
    media.push({ name, data: await f.async('uint8array') }); mediaByTarget.set(path, name);
    return name;
  };

  const runHtml = async (r: Element): Promise<string> => {
    const pr = child(r, 'rPr');
    let out = '';
    for (const k of kids(r)) {
      if (k.localName === 't') out += esc(k.textContent ?? '');
      else if (k.localName === 'tab') out += ' ';
      else if (k.localName === 'br' || k.localName === 'cr') out += k.getAttribute('w:type') === 'page' ? '' : '<br/>';
      else if (k.localName === 'noBreakHyphen') out += '-';
      else if (k.localName === 'drawing' || k.localName === 'pict') {
        for (const bl of Array.from(k.getElementsByTagName('*')).filter((e) => e.localName === 'blip' || e.localName === 'imagedata')) {
          const rid = bl.getAttribute('r:embed') ?? bl.getAttribute('r:id') ?? '';
          const src = rid ? await imageFor(rid) : '';
          if (src) out += `<img src="${src}" alt=""/>`;
        }
      }
    }
    if (!out) return '';
    if (pr) {
      if (isOn(child(pr, 'u'))) out = `<u>${out}</u>`;
      if (isOn(child(pr, 'i'))) out = `<em>${out}</em>`;
      if (isOn(child(pr, 'b'))) out = `<strong>${out}</strong>`;
      const va = child(pr, 'vertAlign')?.getAttribute('w:val');
      if (va === 'superscript') out = `<sup>${out}</sup>`; else if (va === 'subscript') out = `<sub>${out}</sub>`;
    }
    return out;
  };
  const inlineHtml = async (p: Element): Promise<string> => {
    let out = '';
    for (const k of kids(p)) {
      if (k.localName === 'r') out += await runHtml(k);
      else if (k.localName === 'hyperlink') {
        let inner = ''; for (const r of kids(k)) if (r.localName === 'r') inner += await runHtml(r);
        const rid = k.getAttribute('r:id'); const rel = rid ? rels.get(rid) : undefined;
        out += rel?.external && /^(https?:|mailto:)/i.test(rel.target) ? `<a href="${esc(rel.target)}">${inner}</a>` : inner;
      } else if (k.localName === 'smartTag' || k.localName === 'ins' || k.localName === 'sdt') {
        const c = k.localName === 'sdt' ? child(k, 'sdtContent') ?? k : k;
        for (const r of kids(c)) if (r.localName === 'r') out += await runHtml(r);
      }
    }
    return out;
  };

  let html = ''; let listOpen: 'ul' | 'ol' | null = null;
  const closeList = () => { if (listOpen) { html += `</${listOpen}>`; listOpen = null; } };

  const blockToHtml = async (el: Element): Promise<void> => {
    if (el.localName === 'sdt') { const c = child(el, 'sdtContent'); if (c) for (const k of kids(c)) await blockToHtml(k); return; }
    if (el.localName === 'p') {
      const ppr = child(el, 'pPr'); const styleId = child(ppr ?? el, 'pStyle')?.getAttribute('w:val') ?? '';
      const sname = styleNames.get(styleId) ?? styleId.toLowerCase();
      const inner = (await inlineHtml(el));
      const textOnly = inner.replace(/<[^>]+>/g, '').trim();
      const numPr = ppr ? child(ppr, 'numPr') : undefined;
      let hm: RegExpExecArray | null;
      if (numPr && child(numPr, 'numId')?.getAttribute('w:val') !== '0' && textOnly) {
        const kind = ordered.get(child(numPr, 'numId')?.getAttribute('w:val') ?? '') ? 'ol' : 'ul';
        if (listOpen !== kind) { closeList(); html += `<${kind}>`; listOpen = kind; }
        html += `<li>${inner}</li>`; return;
      }
      closeList();
      if (!inner.trim()) return;
      if (sname === 'title') html += `<h1>${stripStrong(inner)}</h1>`;
      else if ((hm = /^(?:heading|überschrift|encabezado|titre)\s*(\d)/.exec(sname) ?? /^heading(\d)/.exec(styleId.toLowerCase()))) html += `<h${Math.min(6, Math.max(1, +hm[1]))}>${stripStrong(inner)}</h${Math.min(6, Math.max(1, +hm[1]))}>`;
      else if (sname === 'subtitle') html += `<h2>${stripStrong(inner)}</h2>`;
      else if (/quote/.test(sname)) html += `<blockquote><p>${inner}</p></blockquote>`;
      else html += `<p>${inner}</p>`;
      return;
    }
    if (el.localName === 'tbl') {
      closeList();
      let t = '<table><tbody>';
      for (const tr of kids(el).filter((k) => k.localName === 'tr')) {
        t += '<tr>';
        for (const tc of kids(tr).filter((k) => k.localName === 'tc')) {
          const parts: string[] = [];
          for (const p of kids(tc).filter((k) => k.localName === 'p')) { const s = await inlineHtml(p); if (s.trim()) parts.push(s); }
          t += `<td>${parts.join('<br/>')}</td>`;
        }
        t += '</tr>';
      }
      html += t + '</tbody></table>';
    }
  };
  const bodyEl = Array.from(doc.getElementsByTagName('*')).find((e) => e.localName === 'body');
  if (bodyEl) for (const el of kids(bodyEl)) await blockToHtml(el);
  closeList();

  let title = '', author = '';
  const core = zip.file('docProps/core.xml');
  if (core) {
    const cd = xml(await core.async('string'));
    const get = (n: string) => Array.from(cd.getElementsByTagName('*')).find((e) => e.localName === n)?.textContent?.trim() ?? '';
    title = get('title'); author = get('creator');
  }
  return { title: title || fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(), author, body: div(html), media };
}
const stripStrong = (h: string) => h.replace(/<\/?strong>/g, '');

// ------------------------------------------------------------------ images
async function parseImage(buf: ArrayBuffer, fileName: string, ocrParagraphs: string[] = []): Promise<Parsed> {
  const ext = extOf(fileName) === 'jpeg' ? 'jpg' : extOf(fileName);
  const name = `media/page.${ext}`;
  const body = document.createElement('div');
  const p = document.createElement('p'); const img = document.createElement('img'); img.setAttribute('src', name); img.setAttribute('alt', fileName); p.appendChild(img); body.appendChild(p);
  // text recognized from the picture (OCR) goes under it so it can be highlighted, searched and read aloud
  if (ocrParagraphs.length) { body.appendChild(document.createElement('hr')); for (const t of ocrParagraphs) { const q = document.createElement('p'); q.textContent = t; body.appendChild(q); } }
  return { title: fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(), author: '', body, media: [{ name, data: buf }] };
}

// ------------------------------------------------------------------ chapters + EPUB writer
const MAX_CHAPTER_CHARS = 30000; // big chapters make the reader slow to mark; split at paragraph borders
const textLen = (n: Element) => (n.textContent ?? '').length;

function splitIntoChapters(body: HTMLElement, fallbackTitle: string): { title: string; nodes: Element[] }[] {
  const blocks = Array.from(body.children);
  const count = (tag: string) => blocks.filter((b) => b.tagName === tag).length;
  const level = count('H1') >= 2 ? 'H1' : count('H2') >= 2 ? 'H2' : count('H1') === 1 && blocks.length > 1 ? '' : '';
  const chapters: { title: string; nodes: Element[] }[] = [];
  let cur: { title: string; nodes: Element[] } = { title: '', nodes: [] };
  const push = () => { if (cur.nodes.length) chapters.push(cur); };
  for (const b of blocks) {
    if (level && b.tagName === level) { push(); cur = { title: (b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 90), nodes: [b] }; }
    else cur.nodes.push(b);
  }
  push();
  // name unnamed ones using the first heading inside, else a number
  const out: { title: string; nodes: Element[] }[] = [];
  for (const ch of chapters) {
    if (!ch.title) { const h = ch.nodes.find((x) => /^H[1-6]$/.test(x.tagName)); ch.title = h ? (h.textContent ?? '').trim().slice(0, 90) : ''; }
    // split oversize chapters
    let part: Element[] = [], size = 0, k = 1;
    for (const nd of ch.nodes) {
      const l = textLen(nd);
      if (part.length && size + l > MAX_CHAPTER_CHARS) { out.push({ title: ch.title, nodes: part }); part = []; size = 0; k++; }
      part.push(nd); size += l;
    }
    if (part.length) out.push({ title: ch.title, nodes: part });
    void k;
  }
  // number the unnamed / repeated pieces
  let lastBase = '', seq = 0;
  out.forEach((c, i) => {
    const base = c.title || fallbackTitle;
    if (base === lastBase) { seq++; c.title = `${base} (part ${seq + 1})`; } else { lastBase = base; seq = 0; c.title = c.title || (out.length > 1 ? `Section ${i + 1}` : fallbackTitle); }
  });
  return out;
}

function toXhtml(nodes: Element[]): string {
  const ser = new XMLSerializer();
  return nodes.map((n) => ser.serializeToString(n)).join('\n');
}

const MEDIA_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

async function writeEpub(p: Parsed): Promise<Converted> {
  const chapters = splitIntoChapters(p.body, p.title || 'Document');
  if (!chapters.length) throw new Error('No readable content was found in this file');
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const items: string[] = [], spine: string[] = [], nav: string[] = [];
  chapters.forEach((c, i) => {
    const id = `c${i + 1}`;
    zip.file(`OEBPS/${id}.xhtml`, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${esc(c.title)}</title></head><body>${toXhtml(c.nodes)}</body></html>`);
    items.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="${id}"/>`);
    nav.push(`<li><a href="${id}.xhtml">${esc(c.title)}</a></li>`);
  });
  p.media.forEach((m, i) => {
    zip.file(`OEBPS/${m.name}`, m.data as Uint8Array);
    items.push(`<item id="m${i + 1}" href="${m.name}" media-type="${MEDIA_TYPES[m.name.split('.').pop()!] ?? 'application/octet-stream'}"/>`);
  });
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${nav.join('')}</ol></nav></body></html>`);
  items.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">converted</dc:identifier><dc:title>${esc(p.title)}</dc:title>${p.author ? `<dc:creator>${esc(p.author)}</dc:creator>` : ''}<dc:language>und</dc:language></metadata><manifest>${items.join('')}</manifest><spine>${spine.join('')}</spine></package>`);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  return { blob, title: p.title, author: p.author, textLength: textLen(p.body) };
}

/** Sniff-check that the bytes really look like the claimed format. Returns an error message or null. */
export function checkSource(kind: SourceKind, buf: ArrayBuffer): string | null {
  const b = new Uint8Array(buf.slice(0, 16));
  const ascii = String.fromCharCode(...b);
  if (kind === 'docx') return b[0] === 0x50 && b[1] === 0x4b ? null : (b[0] === 0xd0 && b[1] === 0xcf ? 'This is an old Word (.doc) file renamed to .docx. Open it in Word or Google Docs and save it as DOCX.' : 'This file is not a real DOCX (it may be damaged).');
  if (kind === 'rtf') return ascii.startsWith('{\\rtf') ? null : 'This file is not a real RTF document.';
  if (kind === 'image') {
    const png = b[0] === 0x89 && b[1] === 0x50; const jpg = b[0] === 0xff && b[1] === 0xd8; const webp = ascii.startsWith('RIFF') && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
    return png || jpg || webp ? null : 'This image file is damaged or not a real JPG, PNG or WEBP.';
  }
  // text kinds: binary files (NUL bytes) are not text
  const probe = new Uint8Array(buf.slice(0, 4096));
  if (probe.includes(0) && !(probe[0] === 0xff && probe[1] === 0xfe) && !(probe[0] === 0xfe && probe[1] === 0xff)) return 'This file contains binary data, so it is not a readable text document.';
  return null;
}

export async function convertToEpub(blob: Blob, kind: SourceKind, fileName: string, ocrParagraphs: string[] = []): Promise<Converted> {
  const buf = await blob.arrayBuffer();
  let parsed: Parsed;
  switch (kind) {
    case 'txt': parsed = parseTxt(decodeText(buf), fileName); break;
    case 'md': parsed = parseMarkdown(decodeText(buf), fileName); break;
    case 'html': parsed = parseHtml(decodeText(buf), fileName); break;
    case 'rtf': parsed = parseRtf(decodeText(buf), fileName); break;
    case 'docx': parsed = await parseDocx(buf, fileName); break;
    case 'image': parsed = await parseImage(buf, fileName, ocrParagraphs); break;
  }
  if (kind !== 'image' && !(parsed.body.textContent ?? '').trim()) throw new Error('This file has no readable text');
  return writeEpub(parsed);
}

const LABELS: Record<SourceKind, string> = { txt: 'TXT', md: 'Markdown', html: 'HTML', rtf: 'RTF', docx: 'DOCX', image: 'Image' };
/** Short format name shown on cards, e.g. "PDF", "EPUB", "DOCX". */
export function formatLabel(book: { format: string; source?: SourceKind }): string {
  return book.source ? LABELS[book.source] : book.format.toUpperCase();
}
