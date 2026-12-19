/**
 * Text anchoring: converts a DOM selection into a stable (unit, start, end, quote, prefix, suffix)
 * description, and paints saved annotations back onto the DOM.
 *
 * "Unit" = a PDF page or an EPUB chapter. Offsets are counted over the concatenated text of every
 * text node inside the container, so wrapping text in <span> marks never changes them.
 */
import type { Annotation } from './types';
import { HIGHLIGHT_COLORS } from './types';

const CTX = 40;

export interface SelectionAnchor { start: number; end: number; quote: string; prefix: string; suffix: string; rect: DOMRect }

export function containerText(root: Node): string {
  const r = document.createRange();
  r.selectNodeContents(root);
  return r.toString();
}

function offsetOf(root: Node, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(root);
  r.setEnd(node, offset);
  return r.toString().length;
}

/** Read the current selection if it lies inside `root`. */
export function selectionAnchor(root: HTMLElement): SelectionAnchor | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const start = offsetOf(root, range.startContainer, range.startOffset);
  const end = offsetOf(root, range.endContainer, range.endOffset);
  if (end <= start) return null;
  const full = containerText(root);
  const quote = full.slice(start, end);
  if (!quote.trim()) return null;
  return {
    start, end, quote,
    prefix: full.slice(Math.max(0, start - CTX), start),
    suffix: full.slice(end, end + CTX),
    rect: range.getBoundingClientRect(),
  };
}

/** Remove every mark we added and merge split text nodes again. */
export function clearMarks(root: HTMLElement, selector = '.nh-mark') {
  const marks = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const parents = new Set<Node>();
  for (const m of marks) {
    const p = m.parentNode;
    if (!p) continue;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    p.removeChild(m);
    parents.add(p);
  }
  parents.forEach((p) => p.normalize());
}

function textNodesOf(root: Node): Text[] {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  let n: Node | null;
  while ((n = w.nextNode())) out.push(n as Text);
  return out;
}

/** Wrap the character range [start,end) in spans. Returns the first span created. */
export function wrapRange(
  root: HTMLElement, start: number, end: number,
  make: () => HTMLElement,
): HTMLElement | null {
  let acc = 0;
  let first: HTMLElement | null = null;
  for (const node of textNodesOf(root)) {
    const len = node.data.length;
    const s = Math.max(start, acc), e = Math.min(end, acc + len);
    if (e > s) {
      const r = document.createRange();
      r.setStart(node, s - acc);
      r.setEnd(node, e - acc);
      const span = make();
      try { r.surroundContents(span); } catch { /* ignore odd nodes */ }
      if (!first) first = span;
    }
    acc += len;
    if (acc >= end) break;
  }
  return first;
}

/** Find where an annotation really is now: trust offsets if the quote matches, else search by context. */
export function resolveRange(full: string, a: Pick<Annotation, 'start' | 'end' | 'quote' | 'prefix' | 'suffix'>): [number, number] | null {
  if (a.start == null || a.end == null || !a.quote) return null;
  if (full.slice(a.start, a.end) === a.quote) return [a.start, a.end];
  const hits: number[] = [];
  let i = -1;
  while ((i = full.indexOf(a.quote, i + 1)) !== -1) hits.push(i);
  if (!hits.length) return null;
  let best = hits[0], bestScore = -1;
  for (const h of hits) {
    let score = 0;
    const pre = full.slice(Math.max(0, h - a.prefix.length), h);
    const suf = full.slice(h + a.quote.length, h + a.quote.length + a.suffix.length);
    for (let k = 1; k <= Math.min(pre.length, a.prefix.length); k++) if (pre[pre.length - k] === a.prefix[a.prefix.length - k]) score++; else break;
    for (let k = 0; k < Math.min(suf.length, a.suffix.length); k++) if (suf[k] === a.suffix[k]) score++; else break;
    score -= Math.abs(h - a.start) / 1e6;
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return [best, best + a.quote.length];
}

/** Paint all annotations of one unit. Safe to call repeatedly. */
export function paintAnnotations(root: HTMLElement, list: Annotation[]) {
  clearMarks(root);
  const full = containerText(root);
  for (const a of list) {
    if (a.kind === 'bookmark') continue;
    const range = resolveRange(full, a);
    if (!range) continue;
    const rgb = (HIGHLIGHT_COLORS[a.color] ?? HIGHLIGHT_COLORS.blue).css;
    wrapRange(root, range[0], range[1], () => {
      const s = document.createElement('span');
      s.className = `nh-mark nh-${a.kind}`;
      s.dataset.ann = a.id;
      s.style.setProperty('--c', rgb);
      return s;
    });
  }
}

/** Temporary highlight of the passage being read aloud. */
export function paintSpeaking(root: HTMLElement, passage: string | null): HTMLElement | null {
  clearMarks(root, '.nh-speaking');
  if (!passage) return null;
  const full = containerText(root);
  const found = findLoose(full, passage);
  if (!found) return null;
  return wrapRange(root, found[0], found[1], () => {
    const s = document.createElement('span');
    s.className = 'nh-speaking';
    return s;
  });
}

/** Locate `needle` in `hay` ignoring differences in whitespace. */
export function findLoose(hay: string, needle: string): [number, number] | null {
  const map: number[] = [];
  let norm = '';
  let lastSpace = true;
  for (let i = 0; i < hay.length; i++) {
    const c = hay[i];
    if (/\s/.test(c)) { if (!lastSpace) { norm += ' '; map.push(i); lastSpace = true; } }
    else { norm += c; map.push(i); lastSpace = false; }
  }
  const n = needle.replace(/\s+/g, ' ').trim();
  if (!n) return null;
  let idx = norm.indexOf(n);
  if (idx === -1 && n.length > 60) idx = norm.indexOf(n.slice(0, 60)); // fall back to the beginning
  if (idx === -1) return null;
  const endNorm = Math.min(idx + n.length, norm.length) - 1;
  return [map[idx], map[endNorm] + 1];
}

const BLOCK = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TR', 'BR', 'SECTION', 'ARTICLE', 'PRE', 'FIGCAPTION', 'DT', 'DD']);

/** Plain text for speech: block elements become line breaks. Works on detached DOM. */
export function domToPlainText(root: Node): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) { out += (n as Text).data; return; }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'SVG') return;
    el.childNodes.forEach(walk);
    if (BLOCK.has(tag)) out += '\n';
  };
  walk(root);
  return out.replace(/[ \t ]+/g, ' ').replace(/ *\n[ \n]*/g, '\n').trim();
}
