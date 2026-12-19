import { useSyncExternalStore } from 'react';
import { ocr } from './service';

/** Re-renders the component whenever OCR progress or results change. Returns a changing number. */
export const useOcrVersion = () => useSyncExternalStore(ocr.subscribe, ocr.getVersion, ocr.getVersion);
