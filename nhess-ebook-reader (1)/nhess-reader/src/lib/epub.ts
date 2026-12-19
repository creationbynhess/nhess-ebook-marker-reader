/**
 * Minimal, dependency-light EPUB engine built on JSZip.
 * An EPUB is a ZIP: META-INF/container.xml -> OPF (metadata, manifest, spine) -> XHTML chapters.
 *
 * Design choice: publisher CSS is intentionally NOT applied. Chapters are sanitized (no scripts,
 * no remote content) and shown with the reader's own typography, so font size, spacing,
 * width and light/dark reading themes work reliably on every book.
 */
import JSZip from 'jszip';
import { domToPlainText } from './anchor';
import { convertToEpub, type SourceKind } from './convert';

export interface TocItem { title: string; spine: number; frag: string; depth: number }

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
};

function dirname(p: string) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }

export function resolvePath(base: string, rel: string): string {
  let r = rel;
  try { r = decodeURIComponent(rel); } catch { /* keep */ }
  if (r.startsWith('/')) r = r.slice(1);
  else r = dirname(base) + r;
  const out: string[] = [];
  for (const part of r.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

function parseXml(text: string, type: DOMParserSupportedType = 'application/xml'): Document {
  const doc = new DOMParser().parseFromString(text, type);
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid XML');
  return doc;
}

const byName = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name);

export class Epub {
  zip!: JSZip;
  title = '';
  author = '';
  spine: { id: string; path: string }[] = [];
  toc: TocItem[] = [];
  private opfPath = '';
  private manifest = new Map<string, { href: string; type: string; props: string }>();
  private coverPath: string | undefined;
  private urls: string[] = [];

  static async open(blob: Blob): Promise<Epub> {
    const e = new Epub();
    e.zip = await JSZip.loadAsync(blob);
    await e.parse();
    return e;
  }

  /** Open a stored book: real EPUBs directly, other formats via an in-memory conversion of the original file. */
  static async openAny(blob: Blob, source?: SourceKind, fileName = 'Document', ocrParagraphs: string[] = []): Promise<Epub> {
    if (!source) return Epub.open(blob);
    return Epub.open((await convertToEpub(blob, source, fileName, ocrParagraphs)).blob);
  }

  private async read(path: string): Promise<string> {
    const f = this.zip.file(path) ?? this.zip.file(decodeURI(path));
    if (!f) throw new Error('Missing file in EPUB: ' + path);
    return f.async('string');
  }

  private async parse() {
    const container = parseXml(await this.read('META-INF/container.xml'));
    const rootfile = byName(container, 'rootfile')[0];
    const opf = rootfile?.getAttribute('full-path');
    if (!opf) throw new Error('Not a valid EPUB (no package file)');
    this.opfPath = opf;
    const doc = parseXml(await this.read(opf));

    this.title = (byName(doc, 'title')[0]?.textContent ?? '').trim();
    this.author = byName(doc, 'creator').map((c) => (c.textContent ?? '').trim()).filter(Boolean).join(', ');

    for (const it of byName(doc, 'item')) {
      const id = it.getAttribute('id'), href = it.getAttribute('href');
      if (!id || !href) continue;
      this.manifest.set(id, {
        href: resolvePath(opf, href),
        type: it.getAttribute('media-type') ?? '',
        props: it.getAttribute('properties') ?? '',
      });
    }
    for (const ref of byName(doc, 'itemref')) {
      if (ref.getAttribute('linear') === 'no') continue;
      const m = this.manifest.get(ref.getAttribute('idref') ?? '');
      if (m && this.zip.file(m.href) || (m && this.zip.file(decodeURI(m.href)))) this.spine.push({ id: ref.getAttribute('idref')!, path: m.href });
    }
    if (!this.spine.length) throw new Error('This EPUB has no readable chapters');

    // cover
    for (const [, m] of this.manifest) if (m.props.split(/\s+/).includes('cover-image')) this.coverPath = m.href;
    if (!this.coverPath) {
      const meta = byName(doc, 'meta').find((m) => m.getAttribute('name') === 'cover');
      const m = meta && this.manifest.get(meta.getAttribute('content') ?? '');
      if (m) this.coverPath = m.href;
    }
    if (!this.coverPath) {
      for (const [id, m] of this.manifest) if (m.type.startsWith('image/') && /cover/i.test(id + m.href)) { this.coverPath = m.href; break; }
    }

    // table of contents
    try {
      const nav = [...this.manifest.values()].find((m) => m.props.split(/\s+/).includes('nav'));
      if (nav) await this.parseNav(nav.href);
    } catch { /* fall through to NCX */ }
    if (!this.toc.length) {
      try {
        const tocId = byName(doc, 'spine')[0]?.getAttribute('toc');
        const ncx = (tocId && this.manifest.get(tocId)) || [...this.manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
        if (ncx) await this.parseNcx(ncx.href);
      } catch { /* ignore */ }
    }
    if (!this.toc.length) this.toc = this.spine.map((_, i) => ({ title: `Section ${i + 1}`, spine: i, frag: '', depth: 0 }));
  }

  private spineIndexOf(path: string) { return this.spine.findIndex((s) => s.path === path); }

  private addToc(title: string, hrefRaw: string, base: string, depth: number) {
    const [p, frag = ''] = hrefRaw.split('#');
    const spine = this.spineIndexOf(resolvePath(base, p || base.split('/').pop()!));
    if (spine >= 0 && title.trim()) this.toc.push({ title: title.trim().replace(/\s+/g, ' '), spine, frag, depth });
  }

  private async parseNav(path: string) {
    const html = new DOMParser().parseFromString(await this.read(path), 'text/html');
    const navs = Array.from(html.querySelectorAll('nav'));
    const nav = navs.find((n) => (n.getAttribute('epub:type') ?? n.getAttribute('type') ?? '').includes('toc')) ?? navs[0];
    if (!nav) return;
    nav.querySelectorAll('a').forEach((a) => {
      let depth = 0;
      for (let p = a.parentElement; p && p !== nav; p = p.parentElement) if (p.tagName === 'OL' || p.tagName === 'UL') depth++;
      this.addToc(a.textContent ?? '', a.getAttribute('href') ?? '', path, Math.max(0, depth - 1));
    });
  }

  private async parseNcx(path: string) {
    const doc = parseXml(await this.read(path));
    for (const np of byName(doc, 'navPoint')) {
      let depth = 0;
      for (let p = np.parentElement; p; p = p.parentElement) if (p.localName === 'navPoint') depth++;
      const label = byName(np, 'text')[0]?.textContent ?? '';
      const content = byName(np, 'content')[0]?.getAttribute('src') ?? '';
      this.addToc(label, content, path, depth);
    }
  }

  titleForSpine(i: number): string {
    let best = '';
    for (const t of this.toc) if (t.spine <= i) best = t.title;
    return best || `Section ${i + 1}`;
  }

  async coverBlob(): Promise<Blob | undefined> {
    if (!this.coverPath) return undefined;
    const f = this.zip.file(this.coverPath) ?? this.zip.file(decodeURI(this.coverPath));
    if (!f) return undefined;
    const ext = this.coverPath.split('.').pop()!.toLowerCase();
    return new Blob([await f.async('arraybuffer')], { type: MIME[ext] ?? 'image/jpeg' });
  }

  private async blobUrl(path: string): Promise<string | null> {
    const f = this.zip.file(path) ?? this.zip.file(decodeURI(path));
    if (!f) return null;
    const ext = path.split('.').pop()!.toLowerCase();
    const url = URL.createObjectURL(new Blob([await f.async('arraybuffer')], { type: MIME[ext] ?? 'application/octet-stream' }));
    this.urls.push(url);
    return url;
  }

  /** Sanitized DOM for one chapter. Remember to call releaseUrls() when the chapter is replaced. */
  async chapterNode(index: number, withImages = true): Promise<HTMLElement> {
    const path = this.spine[index].path;
    const raw = await this.read(path);
    let doc: Document;
    try { doc = parseXml(raw, 'application/xhtml+xml'); } catch { doc = new DOMParser().parseFromString(raw, 'text/html'); }
    const body = doc.getElementsByTagName('body')[0];
    const box = document.createElement('div');
    if (body) Array.from(body.childNodes).forEach((n) => box.appendChild(document.importNode(n, true)));

    box.querySelectorAll('script,style,link,meta,base,iframe,object,embed,form,input,button,select,textarea,audio,video,noscript,foreignObject,title')
      .forEach((n) => n.remove());
    for (const el of Array.from(box.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        const n = attr.name.toLowerCase();
        if (n.startsWith('on') || n === 'style' || n === 'class' || n === 'srcset') el.removeAttribute(attr.name);
      }
    }
    // links
    box.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') ?? '';
      if (/^(https?:|mailto:)/i.test(href)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); return; }
      if (/^javascript:/i.test(href)) { a.removeAttribute('href'); return; }
      const [p, frag = ''] = href.split('#');
      const target = p ? this.spineIndexOf(resolvePath(path, p)) : index;
      a.setAttribute('href', '#');
      if (target >= 0) { (a as HTMLElement).dataset.spine = String(target); (a as HTMLElement).dataset.frag = frag; }
    });
    // images
    const imgs = Array.from(box.querySelectorAll('img,image'));
    for (const img of imgs) {
      const attr = img.tagName.toLowerCase() === 'img' ? 'src' : (img.hasAttribute('href') ? 'href' : 'xlink:href');
      const src = img.getAttribute(attr) ?? img.getAttribute('xlink:href') ?? '';
      if (!withImages || /^(https?:|data:)/i.test(src) || !src) {
        if (/^https?:/i.test(src) || !withImages) img.remove();
        continue;
      }
      const url = await this.blobUrl(resolvePath(path, src));
      if (url) { img.setAttribute(attr, url); if (attr !== 'src') img.setAttribute('href', url); } else img.remove();
    }
    return box;
  }

  async chapterText(index: number): Promise<string> {
    const node = await this.chapterNode(index, false);
    return domToPlainText(node);
  }

  releaseUrls() { this.urls.forEach((u) => URL.revokeObjectURL(u)); this.urls = []; }
  dispose() { this.releaseUrls(); }
}
