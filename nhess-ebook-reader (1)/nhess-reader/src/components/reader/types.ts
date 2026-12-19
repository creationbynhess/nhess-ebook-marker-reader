import type { Annotation, Book, Locator, Settings } from '../../lib/types';
import type { SelectionAnchor } from '../../lib/anchor';
import type { TocItem } from '../../lib/epub';

export interface ReaderHandle {
  /** Navigate. unit = pdf page (1-based) or epub chapter index (0-based). */
  goTo(t: { unit: number; scroll?: number; annotationId?: string; frag?: string }): void;
  getUnitText(unit: number): Promise<string>;
  unitCount: number;
  currentLocation(): Locator;
  unitLabel(unit: number): string;
}

export interface SelectionInfo { unit: number; anchor: SelectionAnchor }

export interface ViewProps {
  book: Book;
  blob: Blob;
  settings: Settings;
  initial: Locator | null;
  annotations: Annotation[];
  speaking: { unit: number; text: string | null } | null;
  onLocation: (loc: Locator, percent: number) => void;
  onSelection: (s: SelectionInfo | null) => void;
  onMarkClick: (id: string, rect: DOMRect) => void;
  onOpenOcr?: () => void;
  onReady: (info: { toc: TocItem[]; unitCount: number }) => void;
  onError: (msg: string) => void;
}

export const isTyping = (t: EventTarget | null) =>
  !!(t as HTMLElement | null)?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"]');

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
