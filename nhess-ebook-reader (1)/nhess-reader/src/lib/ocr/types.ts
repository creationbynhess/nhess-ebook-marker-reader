/** One recognized word. Box is normalized to the page (0..1) so it survives any zoom level. */
export interface OcrWord { t: string; c: number; b: [number, number, number, number]; l: number; p: number }

/** Stored OCR result for one page (PDF) or one image (unit 0). Cached in IndexedDB; the original file is never changed. */
export interface OcrPage {
  key: string; // `${bookId}:${unit}`
  bookId: string;
  unit: number;
  lang: string;
  /** average word confidence, 0..100 */
  conf: number;
  words: OcrWord[];
  /** true once the user corrected something */
  edited: boolean;
  /** image-cleanup steps that were applied before recognition */
  steps: string[];
  at: number;
}

/** What an engine returns, with pixel boxes in the image that was recognized. */
export interface RawResult { width: number; height: number; words: { t: string; c: number; box: [number, number, number, number]; line: number; par: number }[] }

export interface OcrEngine {
  recognize(image: HTMLCanvasElement, lang: string, signal?: AbortSignal): Promise<RawResult>;
  dispose(): void;
}

export const LOW_CONFIDENCE = 75;

export const OCR_LANGS: { code: string; name: string }[] = [
  { code: 'eng', name: 'English' },
  { code: 'fil', name: 'Filipino' },
  { code: 'eng+fil', name: 'English + Filipino' },
];
