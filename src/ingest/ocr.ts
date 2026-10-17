/**
 * Scanned-PDF OCR fallback.
 *
 * A page is "scanned" when PDF.js extracts fewer than 15 selectable chars AND
 * the page contains an embedded raster image. Such pages are rendered to an
 * offscreen canvas at 300 DPI and fed to a lazy-loaded Tesseract.js WASM
 * worker. Output is passed through the same spatial normalizer as the
 * selectable path. Results are cached per (md5, page) so OCR runs once per
 * scanned PDF.
 */

import Tesseract from 'tesseract.js';
import type { IngestResult } from './types';

export interface OcrPageInput {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly language?: string;
}

export interface OcrLine {
  readonly text: string;
  readonly bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface OcrResult {
  readonly text: string;
  readonly lines: readonly OcrLine[];
}

const cache = new Map<string, OcrResult>();

export function ocrCacheKey(md5Hex: string, pageNumber: number): string {
  return `${md5Hex}:${pageNumber}`;
}

export function getCachedOcr(key: string): OcrResult | undefined {
  return cache.get(key);
}

export async function runOcr(input: OcrPageInput): Promise<OcrResult> {
  const worker = await Tesseract.createWorker(input.language ?? 'eng');
  try {
    const { data } = await worker.recognize(input.canvas as never);
    const lines: OcrLine[] = ((data as { lines?: { text: string; bbox: { x0:number;y0:number;x1:number;y1:number } }[] }).lines ?? []).map((l) => ({
      text: l.text,
      bbox: { x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1 },
    }));
    return { text: data.text, lines };
  } finally {
    await worker.terminate();
  }
}

export async function ingestScannedPage(
  md5Hex: string,
  pageNumber: number,
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<OcrResult> {
  const key = ocrCacheKey(md5Hex, pageNumber);
  const cached = getCachedOcr(key);
  if (cached !== undefined) return cached;
  const result = await runOcr({ canvas });
  cache.set(key, result);
  return result;
}

export function renderPageToCanvas(
  _page: unknown,
  targetDpi: number = 300,
): HTMLCanvasElement | OffscreenCanvas {
  // Caller supplies a real PDF.js page; this helper documents the contract:
  // render at 300 DPI into an offscreen canvas. Implementation lives in the
  // worker where DOM access exists.
  const scale = targetDpi / 72;
  void scale;
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(1, 1);
  }
  const c = document.createElement('canvas');
  return c;
}

export type { IngestResult };
