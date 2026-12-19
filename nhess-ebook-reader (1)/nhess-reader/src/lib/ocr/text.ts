import type { OcrPage, OcrWord } from './types';

/** Rebuild readable text from recognized words: words -> lines -> paragraphs (blank line between paragraphs). */
export function wordsToParagraphs(words: OcrWord[]): string[] {
  const pars: string[] = [];
  let curPar = -1, curLine = -1, text = '';
  for (const w of words) {
    if (w.p !== curPar) { if (text.trim()) pars.push(text.trim()); text = ''; curPar = w.p; curLine = w.l; }
    else if (w.l !== curLine) {
      curLine = w.l;
      // join a word that was hyphenated across the line break
      if (/[a-z]-$/.test(text) && /^[a-z]/.test(w.t)) text = text.slice(0, -1); else text += ' ';
    } else text += ' ';
    text += w.t;
  }
  if (text.trim()) pars.push(text.trim());
  return pars;
}

export const pageToText = (p: Pick<OcrPage, 'words'>): string => wordsToParagraphs(p.words).join('\n\n');

export function averageConfidence(words: OcrWord[]): number {
  const w = words.filter((x) => x.t.trim());
  if (!w.length) return 0;
  return Math.round(w.reduce((a, x) => a + x.c * Math.max(1, x.t.length), 0) / w.reduce((a, x) => a + Math.max(1, x.t.length), 0));
}
